import Foundation

/// What the app and its screen extension say to each other: two programs, which share a folder and
/// these signals of the system. A signal carries nothing but its name.
enum ScreenSignal: String, CaseIterable {
    /// From the extension: the person started it, or it is over.
    case started, stopped
    /// From the app: stop, and stop because no call is there to show it in.
    case end, refuse

    /// The shared group, from the Info.plist of the app and of the extension. Nil in a build
    /// without it.
    static var group: String? {
        Bundle.main.object(forInfoDictionaryKey: "RTCAppGroupIdentifier") as? String
    }

    private var name: String? { Self.group.map { "\($0).screen.\(rawValue)" } }

    func send() {
        guard let name else { return }
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(name as CFString), nil,
            nil, true)
    }

    // The system's call has no room for a closure, so there is one listener for the whole program.
    private static var heard: ((ScreenSignal) -> Void)?

    /// On the main queue. Another listener takes the place of the one before.
    static func listen(to signals: [ScreenSignal], _ then: @escaping (ScreenSignal) -> Void) {
        let isFirst = heard == nil
        heard = then
        guard isFirst else { return }
        for signal in signals {
            guard let name = signal.name else { continue }
            CFNotificationCenterAddObserver(
                CFNotificationCenterGetDarwinNotifyCenter(), nil,
                { _, _, name, _, _ in
                    let last = (name?.rawValue as String?)?.split(separator: ".").last
                    guard let signal = last.flatMap({ ScreenSignal(rawValue: String($0)) })
                    else { return }
                    DispatchQueue.main.async { ScreenSignal.heard?(signal) }
                }, name as CFString, nil, .deliverImmediately)
        }
    }

    /// Shared by the two. Nil in a build without it.
    static var folder: URL? {
        group.flatMap {
            FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0)
        }
    }

    /// What iOS shows when it was started with no call open, in the app's language. A file: Apple
    /// asks every extension that reads settings for its reasons.
    private static var note: URL? { folder?.appendingPathComponent("screen-no-call.txt") }
    static var noCall: String? {
        get { note.flatMap { try? String(contentsOf: $0, encoding: .utf8) } }
        set { note.map { try? newValue?.write(to: $0, atomically: true, encoding: .utf8) } }
    }
}
