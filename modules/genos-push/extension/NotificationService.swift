import UserNotifications

/// Opens a Genos notification on the phone, before iOS shows it, and puts the picture of who did it
/// there. When it cannot open it, iOS shows what arrived: a fixed sentence with nothing of the
/// message in it, never the sealed text.
class NotificationService: UNNotificationServiceExtension {
    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent,
            let key = PushKey.read(),
            let words = PushSeal.open(content.userInfo["genos"], key: key)
        else { return contentHandler(request.content) }
        content.title = words.title
        content.subtitle = words.subtitle
        content.body = words.body
        // Where expo-notifications reads the data of a notification from a server.
        var data: [String: Any] = ["url": words.url, "category": words.category]
        data["team"] = words.team
        if let reply = words.reply ?? words.commentReply {
            // With this name iOS offers the Reply, once the app has said what that looks like.
            content.categoryIdentifier = reply.category
            var given = ["id": reply.id, "pass": reply.pass]
            given["chat"] = reply.chat
            given["thread"] = reply.thread
            given["task"] = reply.task
            data["reply"] = given
        }
        content.userInfo["body"] = data
        if let file = PushSound.file(
            chosen: PushSound.chosen(in: PushKey.folder), standard: PushSound.standard,
            sounds: content.sound != nil, category: words.category)
        {
            content.sound = UNNotificationSound(named: UNNotificationSoundName(file))
        }
        contentHandler(PushLook.applied(to: content, for: words))
    }
}
