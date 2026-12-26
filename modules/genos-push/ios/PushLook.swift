import Intents
import UserNotifications

/// Puts the picture of who did it on a notification. What was written to people (a message, a
/// comment, a mention) becomes a communication notification, which shows the picture in place of
/// the app's icon. Apple allows that for direct communications only, so anything else gets the
/// picture small, on the right. With no picture the notification stays as it is.
enum PushLook {
    static func applied(
        to content: UNMutableNotificationContent, for words: PushWords
    ) -> UNNotificationContent {
        guard let picture = PushPictures.picture(for: words) else { return content }
        if words.direct == 1, let message = asMessage(content, words: words, picture: picture) {
            return message
        }
        return attached(picture, to: content)
    }

    /// Nil when iOS refuses, such as a build without the right to send these.
    private static func asMessage(
        _ content: UNMutableNotificationContent, words: PushWords, picture: Data
    ) -> UNNotificationContent? {
        let image = INImage(imageData: picture)
        // Named by the whole title: iOS shows this name where the title was.
        let sender = INPerson(
            personHandle: INPersonHandle(value: words.who ?? words.app ?? "genos", type: .unknown),
            nameComponents: nil, displayName: content.title, image: image,
            contactIdentifier: nil, customIdentifier: words.who)
        // Where it happened is shown under the title only for a conversation of several people.
        let place = content.subtitle
        let me = INPerson(
            personHandle: INPersonHandle(value: "me", type: .unknown), nameComponents: nil,
            displayName: nil, image: nil, contactIdentifier: nil, customIdentifier: nil, isMe: true)
        let intent = INSendMessageIntent(
            recipients: place.isEmpty ? nil : [me],
            outgoingMessageType: .outgoingMessageText,
            // The words stay in the notification: iOS is given none of them to keep.
            content: nil,
            speakableGroupName: place.isEmpty ? nil : INSpeakableString(spokenPhrase: place),
            conversationIdentifier: words.url.isEmpty ? words.category : words.url,
            serviceName: nil, sender: sender, attachments: nil)
        if !place.isEmpty {
            let several = INSendMessageIntentDonationMetadata()
            several.recipientCount = 2
            intent.donationMetadata = several
            intent.setImage(image, forParameterNamed: \.speakableGroupName)
        }
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        interaction.donate(completion: nil)
        do {
            return try content.updating(from: intent)
        } catch {
            NSLog("GENOSPROBE updating failed %@", String(describing: error))
            return nil
        }
    }

    private static func attached(
        _ picture: Data, to content: UNMutableNotificationContent
    ) -> UNNotificationContent {
        // iOS takes the file away, so it gets a copy of its own.
        let file = FileManager.default.temporaryDirectory
            .appendingPathComponent("\(UUID().uuidString).png")
        guard (try? picture.write(to: file)) != nil,
            let shown = try? UNNotificationAttachment(identifier: "who", url: file, options: nil)
        else { return content }
        content.attachments = [shown]
        return content
    }
}
