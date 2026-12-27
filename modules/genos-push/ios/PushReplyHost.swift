import ExpoModulesCore
import ExpoNotifications
import UserNotifications

/// Listens for answers from the start of the app.
public final class PushReplyHost: ExpoAppDelegateSubscriber {
    private let replies = PushReplyDelegate()

    public func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        guard PushKey.group != nil else { return true }
        // Before this returns, or iOS has nobody to give an answer to that woke the app.
        NotificationCenterManager.shared.addDelegate(replies)
        PushReplyDelegate.offer()
        return true
    }
}

/// The Reply of a notification. iOS wakes the app for it without a screen, and the JavaScript starts
/// with the first screen, so the answer is sent from here. One that does not get through stays on
/// the phone, a notification says so, and the app sends it with its own messages when it is opened.
final class PushReplyDelegate: NotificationDelegate {
    private static let action = "genos.reply"
    private static let settings = "genosPushReply"

    /// What the app has said: the server, and the words in the person's language.
    struct Settings: Record {
        @Field var server = ""
        @Field var reply = ""
        @Field var send = ""
        @Field var placeholder = ""
        @Field var commentPlaceholder = ""
        @Field var notSentTitle = ""
        @Field var notSentBody = ""

        fileprivate var stored: [String: String] {
            [
                "server": server, "reply": reply, "send": send, "placeholder": placeholder,
                "commentPlaceholder": commentPlaceholder, "notSentTitle": notSentTitle,
                "notSentBody": notSentBody,
            ]
        }
    }

    static var waiting: PushReplies? {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            .map { PushReplies(folder: $0.appendingPathComponent("notification-replies")) }
    }

    private static var said: [String: String]? {
        UserDefaults.standard.dictionary(forKey: settings) as? [String: String]
    }

    /// From now on a notification that can be answered has a Reply.
    static func set(_ new: Settings) {
        guard said != new.stored else { return }
        UserDefaults.standard.set(new.stored, forKey: settings)
        offer()
    }

    /// Nobody is signed in: no Reply, and nothing that was typed stays.
    static func forget() -> Bool {
        UserDefaults.standard.removeObject(forKey: settings)
        UNUserNotificationCenter.current().setNotificationCategories([])
        return waiting?.clear() ?? true
    }

    /// It is sent, or the app has it: nothing says any more that it was not.
    static func done(_ id: String) {
        waiting?.remove(id)
        UNUserNotificationCenter.current()
            .removeDeliveredNotifications(withIdentifiers: [notice(id)])
    }

    private static func notice(_ id: String) -> String { "genos.reply.\(id)" }

    static func offer() {
        guard let said, let reply = said["reply"], !reply.isEmpty else { return }
        // A message and a comment: the field says which of the two is written.
        UNUserNotificationCenter.current().setNotificationCategories([
            category(PushReply.messageCategory, reply, said, said["placeholder"]),
            category(PushReply.commentCategory, reply, said, said["commentPlaceholder"]),
        ])
    }

    private static func category(
        _ identifier: String, _ reply: String, _ said: [String: String], _ placeholder: String?
    ) -> UNNotificationCategory {
        let action = UNTextInputNotificationAction(
            identifier: Self.action, title: reply,
            // On a locked phone it is unlocked first: nobody else answers as this person.
            options: [.authenticationRequired],
            icon: UNNotificationActionIcon(systemImageName: "arrowshape.turn.up.left"),
            textInputButtonTitle: said["send"] ?? reply,
            textInputPlaceholder: placeholder ?? "")
        return UNNotificationCategory(
            identifier: identifier, actions: [action], intentIdentifiers: [])
    }

    func didReceive(
        _ response: UNNotificationResponse, completionHandler: @escaping () -> Void
    ) -> Bool {
        guard response.actionIdentifier == Self.action else { return false }
        guard let typed = (response as? UNTextInputNotificationResponse)?.userText,
            !typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
            let answer = Self.answer(typed, to: response.notification.request.content)
        else { return true }
        let kept = Self.waiting?.keep(answer) ?? false
        // Asked for before this returns: then iOS may stop the app.
        let time = Thread.isMainThread
            ? MainActor.assumeIsolated { BackgroundTime() }
            : DispatchQueue.main.sync { MainActor.assumeIsolated { BackgroundTime() } }
        Task {
            await Self.send(answer, kept: kept)
            await time.end()
        }
        // The library calls the handler itself.
        return true
    }

    private static func answer(_ text: String, to content: UNNotificationContent) -> PushAnswer? {
        guard let data = content.userInfo["body"] as? [String: Any],
            let given = data["reply"] as? [String: String],
            let id = given["id"], let pass = given["pass"],
            given["chat"] != nil || given["task"] != nil
        else { return nil }
        let task = given["task"]
        // Where one that was not sent is read and sent: a comment's text goes to its task.
        let url = task.map { "/workspace/tasks/task/\($0)" } ?? data["url"] as? String ?? ""
        return PushAnswer(
            reply: PushReply(
                id: id, pass: pass, chat: given["chat"], thread: given["thread"], task: task),
            team: data["team"] as? String, url: url, text: text,
            at: (Date().timeIntervalSince1970 * 1000).rounded())
    }

    /// Sends one that waits. Not `kept`: the phone could not write it, so it is nowhere else.
    /// `again`: the person knows already that it was not sent.
    static func send(_ answer: PushAnswer, kept: Bool = true, again: Bool = false) async {
        let (sent, badge) = await attempt(answer, server: said?["server"] ?? "")
        guard sent else {
            // The app may have taken it meanwhile.
            if !again, !kept || waiting?.has(answer.reply.id) == true {
                await tellNotSent(answer, kept: kept)
            }
            return
        }
        done(answer.reply.id)
        // The open app writes its own number.
        let inFront = await MainActor.run { UIApplication.shared.applicationState == .active }
        if let badge, !inFront {
            try? await UNUserNotificationCenter.current().setBadgeCount(badge)
        }
    }

    private static func attempt(_ answer: PushAnswer, server: String) async -> (Bool, Int?) {
        guard let request = PushAnswer.request(to: server, for: answer) else { return (false, nil) }
        let session = NoRedirects.session()
        defer { session.finishTasksAndInvalidate() }
        // Once more when there was no answer. The server writes one message for one id.
        for _ in 0..<2 {
            guard let (body, response) = try? await session.data(for: request),
                let status = (response as? HTTPURLResponse)?.statusCode
            else { continue }
            guard (200..<300).contains(status) else { return (false, nil) }
            let said = try? JSONSerialization.jsonObject(with: body) as? [String: Any]
            return (true, said?["badge"] as? Int)
        }
        return (false, nil)
    }

    private static func tellNotSent(_ answer: PushAnswer, kept: Bool) async {
        guard let said else { return }
        let content = UNMutableNotificationContent()
        content.title = said["notSentTitle"] ?? ""
        // Its text, where the app will not have it.
        content.body = kept ? said["notSentBody"] ?? "" : answer.text
        content.sound = .default
        if let file = PushSound.file(
            chosen: PushSound.chosen(in: PushKey.folder), standard: PushSound.standard,
            sounds: true, category: "")
        {
            content.sound = UNNotificationSound(named: UNNotificationSoundName(file))
        }
        // A tap leads to the chat or the task, where it is sent. The library gives the app the data of one from
        // the server from under "body", and that of one of our own as it is.
        content.userInfo["url"] = answer.url
        content.userInfo["team"] = answer.team
        try? await UNUserNotificationCenter.current().add(
            UNNotificationRequest(
                identifier: notice(answer.reply.id), content: content, trigger: nil))
    }
}

/// Keeps the app running until something is sent, for as long as iOS allows.
@MainActor
final class BackgroundTime {
    private var id = UIBackgroundTaskIdentifier.invalid

    init() {
        id = UIApplication.shared.beginBackgroundTask(withName: "genos.reply") { [weak self] in
            // iOS calls this on the main thread, and waits for it.
            MainActor.assumeIsolated { self?.end() }
        }
    }

    func end() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

/// What is sent from here goes to our server only.
final class NoRedirects: NSObject, URLSessionTaskDelegate {
    /// It keeps nothing. Whoever makes it ends it.
    static func session() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        return URLSession(
            configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
