import AVFoundation
import CallKit
import ExpoModulesCore
import PushKit
import UserNotifications

/// Listens for calls from the start of the app: iOS starts it for one, on a locked phone too, and
/// ends an app that does not show the call at once.
public final class RingHost: ExpoAppDelegateSubscriber {
    public func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        Ringing.shared.start()
        return true
    }
}

/// A call on iOS's own call screen (MIP-4046). From here it is shown, followed while it rings, and
/// declined, all without the JavaScript. Answered, the app's own call (`phone-calls.ts`) joins it and
/// says how that goes.
///
/// Everything here runs on the main queue.
final class Ringing: NSObject {
    static let shared = Ringing()
    private static let settings = "genosRing"
    /// Then an answer that still joins nothing has failed.
    private static let patience: TimeInterval = 25

    struct Settings: Record {
        @Field var server = ""
        /// Instead of a name that cannot be read.
        @Field var someone = ""
    }

    private enum Stage: String {
        case rings, answered, connected
    }

    private final class Shown {
        let id = UUID()
        let words: RingWords
        var stage = Stage.rings
        var muted = false
        /// How often the microphone was turned on or off on the call screen. The app does the same
        /// then, and passes over what it asked for itself.
        var presses = 0
        /// iOS shows "connecting" until it is fulfilled.
        var answer: CXAnswerCallAction?

        init(_ words: RingWords) {
            self.words = words
        }
    }

    private var call: Shown?
    /// iOS has turned the sound on for a call. Before that nothing can be heard or said.
    private var sound = false
    private var registry: PKPushRegistry?
    private var provider: CXProvider?
    private let controller = CXCallController(queue: .main)
    private var following: Task<Void, Never>?
    private var askedHere = Set<UUID>()
    /// The huddle that was declined here last.
    private var declined: String?
    private var tokenWaits: [(String?) -> Void] = []
    /// Tells the JavaScript, once there is any.
    var onChange: (([String: Any]) -> Void)?

    /// A build that can be signed for it, and not in mainland China, where Apple allows no app this
    /// screen. There a call is a notification, as without this.
    static var isBuilt: Bool {
        let modes = Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String]
        return PushKey.group != nil && modes?.contains("voip") == true
            && Locale.current.region?.identifier != "CN"
    }

    private static var said: [String: String]? {
        UserDefaults.standard.dictionary(forKey: settings) as? [String: String]
    }

    // MARK: What the app says

    /// At the start of the app. Not before somebody is signed in.
    func start() {
        guard Self.isBuilt, Self.said != nil, registry == nil else { return }
        let shown = CXProvider(configuration: Self.look)
        shown.setDelegate(self, queue: .main)
        provider = shown
        let calls = PKPushRegistry(queue: .main)
        calls.delegate = self
        calls.desiredPushTypes = [.voIP]
        registry = calls
    }

    private static var look: CXProviderConfiguration {
        let look = CXProviderConfiguration()
        look.supportsVideo = false
        look.maximumCallGroups = 1
        look.maximumCallsPerCallGroup = 1
        look.supportedHandleTypes = [.generic]
        // The app has its own list. Calling back from the Phone app would lead nowhere.
        look.includesCallsInRecents = false
        look.iconTemplateImageData = UIImage(named: "genos-call-mark")?.pngData()
        return look
    }

    func set(_ new: Settings) {
        UserDefaults.standard.set(
            ["server": new.server, "someone": new.someone], forKey: Self.settings)
        start()
    }

    /// Nobody is signed in: nothing rings here any more.
    func forget() {
        UserDefaults.standard.removeObject(forKey: Self.settings)
        if let call { end(call, .failed) }
        registry?.desiredPushTypes = []
        registry = nil
        provider?.invalidate()
        provider = nil
        tell(token: nil)
    }

    /// Apple's address for calls to this phone. Nil when there is none, or none in time.
    func token(_ done: @escaping (String?) -> Void) {
        guard let registry else { return done(nil) }
        if let known = registry.pushToken(for: .voIP) { return done(Self.hex(known)) }
        tokenWaits.append(done)
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.tell(token: nil) }
    }

    private func tell(token: String?) {
        let waiting = tokenWaits
        tokenWaits = []
        waiting.forEach { $0(token) }
    }

    private static func hex(_ token: Data) -> String {
        token.map { String(format: "%02x", $0) }.joined()
    }

    /// `{call, sound, declined}`, for the JavaScript.
    var state: [String: Any] {
        var said: [String: Any] = ["sound": sound]
        said["declined"] = declined
        if let call {
            said["call"] = [
                "id": call.id.uuidString, "stage": call.stage.rawValue, "muted": call.muted,
                "presses": call.presses, "huddle": call.words.huddle, "channel": call.words.channel,
                "name": call.words.name, "chat": call.words.chat,
            ]
        }
        return said
    }

    private func changed() {
        onChange?(state)
    }

    private func isShown(_ id: String) -> Shown? {
        call?.id.uuidString == id ? call : nil
    }

    /// The app is in the call.
    func joined(_ id: String) {
        guard let call = isShown(id), call.stage == .answered else { return }
        call.stage = .connected
        call.answer?.fulfill()
        call.answer = nil
        changed()
    }

    /// The app is not in the call any more, or did not get in.
    func left(_ id: String, failed: Bool) {
        guard let call = isShown(id) else { return }
        end(call, failed ? .failed : .remoteEnded)
    }

    /// The microphone was turned on or off in the app: the call screen shows the same.
    func mute(_ id: String, _ muted: Bool) {
        guard let call = isShown(id) else { return }
        let action = CXSetMutedCallAction(call: call.id, muted: muted)
        askedHere.insert(action.uuid)
        controller.request(CXTransaction(action: action)) { _ in }
    }

    // MARK: While it rings

    private func end(_ ended: Shown, _ reason: CXCallEndedReason) {
        guard call === ended else { return }
        ended.answer?.fail()
        ended.answer = nil
        provider?.reportCall(with: ended.id, endedAt: nil, reason: reason)
        over()
    }

    private func over() {
        following?.cancel()
        following = nil
        askedHere = []
        call = nil
        changed()
    }

    /// Apple allows no second push that takes a call back, so it is asked for.
    private func follow(_ ringing: Shown) {
        let server = Self.said?["server"] ?? ""
        following = Task { @MainActor [weak self] in
            let session = NoRedirects.session()
            defer { session.invalidateAndCancel() }
            let until = Date().addingTimeInterval(RingWords.seconds)
            while Date() < until {
                var heard: RingState?
                if let request = ringing.words.request(to: server),
                    let (body, _) = try? await session.data(for: request)
                {
                    heard = RingState.read(body)
                }
                guard let self, !Task.isCancelled, self.call === ringing, ringing.stage == .rings
                else { return }
                switch heard {
                case .answered: return self.end(ringing, .answeredElsewhere)
                case .declined: return self.end(ringing, .declinedElsewhere)
                case .over: return self.end(ringing, .remoteEnded)
                case .rings, nil: break
                }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
            }
            guard let self, !Task.isCancelled, ringing.stage == .rings else { return }
            self.end(ringing, .unanswered)
        }
    }

    private func decline(_ words: RingWords) {
        guard let request = words.request(to: Self.said?["server"] ?? "", decline: true) else {
            return
        }
        Task { @MainActor in
            let time = BackgroundTime()
            let session = NoRedirects.session()
            // Once more when there was no answer.
            for _ in 0..<2 {
                if (try? await session.data(for: request)) != nil { break }
            }
            session.finishTasksAndInvalidate()
            time.end()
        }
    }

    /// It was acted on here, so its notification says nothing new.
    private func removeNotice(_ words: RingWords) {
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { delivered in
            let about = delivered.filter {
                let data = $0.request.content.userInfo["body"] as? [String: Any]
                return data?["category"] as? String == "huddle_ring"
                    && data?["url"] as? String == words.url
            }
            center.removeDeliveredNotifications(withIdentifiers: about.map(\.request.identifier))
        }
    }

    /// The JavaScript starts with the first screen, and a locked phone shows none. So it is started
    /// here, without one; the first screen then takes the same (`plugins/with-ring.js`).
    private func startApp() {
        let start = NSSelectorFromString("genosStartWithoutScreen")
        MainActor.assumeIsolated {
            guard let app = UIApplication.shared.delegate as? NSObject, app.responds(to: start)
            else { return }
            app.perform(start)
        }
    }
}

extension Ringing: PKPushRegistryDelegate {
    func pushRegistry(
        _ registry: PKPushRegistry, didUpdate pushCredentials: PKPushCredentials,
        for type: PKPushType
    ) {
        tell(token: Self.hex(pushCredentials.token))
    }

    func pushRegistry(
        _ registry: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType, completion: @escaping () -> Void
    ) {
        guard let provider else { return completion() }
        let words = PushKey.read().flatMap {
            RingWords.open(payload.dictionaryPayload["genos"], key: $0)
        }
        // Each push has to show a call, also one that cannot be read, or one too many.
        let new = call == nil ? words.map(Shown.init) : nil
        let id = new?.id ?? UUID()
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: words?.channel ?? "genos")
        update.localizedCallerName = words?.title ?? Self.said?["someone"] ?? "Genos"
        update.hasVideo = false
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        if let new {
            call = new
            declined = nil
            startApp()
            changed()
        }
        provider.reportNewIncomingCall(with: id, update: update) { [weak self] problem in
            DispatchQueue.main.async {
                defer { completion() }
                guard let self else { return }
                guard let new else {
                    if problem == nil {
                        provider.reportCall(with: id, endedAt: nil, reason: .failed)
                    }
                    return
                }
                guard self.call === new else { return }
                // A Focus is on, or the person blocks the caller: it is not shown.
                if problem != nil { return self.over() }
                self.follow(new)
            }
        }
    }
}

extension Ringing: CXProviderDelegate {
    func providerDidReset(_ provider: CXProvider) {
        call?.answer = nil
        sound = false
        over()
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        guard let call, call.id == action.callUUID, call.stage == .rings else {
            return action.fail()
        }
        following?.cancel()
        call.stage = .answered
        call.answer = action
        removeNotice(call.words)
        startApp()
        changed()
        // Late is better than never: iOS gives up on an action that is not answered in time.
        let soon = action.timeoutDate.timeIntervalSinceNow - 1
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, min(soon, Self.patience))) {
            [weak self] in
            guard let self, self.call === call, call.stage == .answered else { return }
            call.answer?.fulfill()
            call.answer = nil
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.patience) { [weak self] in
            guard let self, call.stage == .answered else { return }
            self.end(call, .failed)
        }
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        if let call, call.id == action.callUUID {
            if call.stage == .rings {
                declined = call.words.huddle
                decline(call.words)
                removeNotice(call.words)
            }
            call.answer?.fail()
            call.answer = nil
            over()
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        if let call, call.id == action.callUUID {
            call.muted = action.isMuted
            if askedHere.remove(action.uuid) == nil {
                call.presses += 1
                changed()
            }
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        sound = true
        changed()
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        sound = false
        changed()
    }
}
