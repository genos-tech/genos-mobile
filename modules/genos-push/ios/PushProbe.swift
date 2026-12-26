// Probe only, never merged: the app posts invented notifications itself, through the same code as
// the notification extension, so that the simulator can be photographed. The simulator does not
// run the extension for a pushed payload.
import ExpoModulesCore
import UIKit
import UserNotifications

public class PushProbe: ExpoAppDelegateSubscriber {
    public func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        if let set = UserDefaults.standard.string(forKey: "genosProbe") { Probe.run(set) }
        return true
    }
}

private enum Probe {
    static func run(_ set: String) {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            NSLog("GENOSPROBE authorized %d", granted ? 1 : 0)
            guard granted else { return }
            if set == "dump" { return dump() }
            center.removeAllDeliveredNotifications()
            center.removeAllPendingNotificationRequests()
            face("aoi", "AO", .systemIndigo)
            face("ben", "BE", .systemBrown)
            face("ken", "KE", .systemPurple)
            // Scheduled now, delivered by iOS after the test has left the app. The first alone and
            // early, for its banner; then the others, the second last so that it is on top.
            let all = samples(set)
            post(all[0], "\(set)-0", after: 14)
            for index in 1..<all.count {
                post(all[index], "\(set)-\(index)", after: 22 + Double(all.count - index))
            }
        }
    }

    /// What iOS says it delivered, and what became of each.
    static func dump() {
        UNUserNotificationCenter.current().getDeliveredNotifications { delivered in
            NSLog("GENOSPROBE delivered %d", delivered.count)
            for one in delivered {
                let content = one.request.content
                NSLog(
                    "GENOSPROBE was %@ attachments %d", one.request.identifier,
                    content.attachments.count)
            }
        }
    }

    static func face(_ id: String, _ letters: String, _ color: UIColor) {
        let size = CGSize(width: 512, height: 512)
        let data = UIGraphicsImageRenderer(size: size).pngData { context in
            color.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIColor.white.withAlphaComponent(0.9).setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 156, y: 96, width: 200, height: 200))
            context.cgContext.fillEllipse(in: CGRect(x: 76, y: 320, width: 360, height: 300))
            (letters as NSString).draw(
                at: CGPoint(x: 176, y: 140),
                withAttributes: [
                    .font: UIFont.boldSystemFont(ofSize: 100), .foregroundColor: color,
                ])
        }
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("\(id).png")
        try? data.write(to: file)
        PushPictures.keep(id, from: file)
    }

    static func post(_ words: PushWords, _ id: String, after: Double) {
        let content = UNMutableNotificationContent()
        content.title = words.title
        content.subtitle = words.subtitle
        content.body = words.body
        content.threadIdentifier = id
        let shown = PushLook.applied(to: content, for: words)
        NSLog(
            "GENOSPROBE %@ picture %d message %d attachments %d", id,
            PushPictures.picture(for: words) == nil ? 0 : 1, shown === content ? 0 : 1,
            shown.attachments.count)
        let later = UNTimeIntervalNotificationTrigger(timeInterval: after, repeats: false)
        UNUserNotificationCenter.current().add(
            UNNotificationRequest(identifier: id, content: shown, trigger: later)
        ) { error in
            if let error { NSLog("GENOSPROBE add failed %@ %@", id, String(describing: error)) }
        }
    }

    static func words(
        _ title: String, _ subtitle: String, _ body: String, who: String?, app: String? = nil,
        direct: Bool, thread: String
    ) -> PushWords {
        PushWords(
            title: title, subtitle: subtitle, body: body, url: "/workspace/\(thread)",
            category: "chats", who: who, app: app, direct: direct ? 1 : nil)
    }

    static func samples(_ set: String) -> [PushWords] {
        switch set {
        case "written":
            return [
                words("Aoi", "", "Can we start at 3?", who: "aoi", direct: true, thread: "dm"),
                words(
                    "Aoi mentioned you", "Design", "@Ken the draft is ready", who: "aoi",
                    direct: true, thread: "gm"),
                words(
                    "Ken mentioned you", "", "I summarised the thread for you", who: "ken",
                    app: "claude", direct: true, thread: "claude"),
                words(
                    "Ben commented on a task", "", "Moved the release to Friday", who: "ben",
                    app: "chatgpt", direct: true, thread: "chatgpt"),
            ]
        case "rest":
            return [
                words(
                    "Claude created a task", "", "Prepare the launch checklist", who: "ken",
                    app: "claude", direct: false, thread: "notice"),
                words(
                    "Aoi reacted 👍", "Design", "Shall we ship it?", who: "aoi", direct: false,
                    thread: "react"),
                words(
                    "Ben assigned you a task", "", "Check the sign-up page", who: "ben",
                    direct: false, thread: "assign"),
                words(
                    "Cem in Design", "", "No picture of Cem is on this phone", who: "cem",
                    direct: true, thread: "none"),
            ]
        default:
            return [
                words("葵", "", "15時からでいいですか？", who: "aoi", direct: true, thread: "dm"),
                words(
                    "Aoiさんがあなたをメンションしました", "設計", "下書きができました。確認をお願いします", who: "aoi",
                    direct: true, thread: "gm"),
                words(
                    "Claudeがタスクを作成しました", "", "公開前のチェックリストを準備する", who: "ken",
                    app: "claude", direct: false, thread: "notice"),
                words(
                    "Ben commented on a task", "", "リリースを金曜日に変更しました", who: "ben",
                    app: "chatgpt", direct: true, thread: "chatgpt"),
            ]
        }
    }
}
