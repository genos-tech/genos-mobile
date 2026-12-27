import Foundation

#if canImport(CryptoKit)
    import CryptoKit
#else
    import Crypto  // swift-crypto, for the test on Linux
#endif

/// What a notification that can be answered brings for the answer (`push_replies.py` in genos-api).
struct PushReply: Codable, Equatable {
    /// The id the message or the comment will have. Sent again under it, it is not written a second
    /// time.
    let id: String
    /// Lets the phone write this one message or comment.
    let pass: String
    /// Where a message goes: the chat, and the first message of the thread when it goes into one.
    let chat: String?
    var thread: String?
    /// The task a comment goes on. One or the other: a chat or a task.
    var task: String?

    /// The notification's category, by which iOS shows the Reply (`PushReplyHost.swift`).
    var category: String { task == nil ? Self.messageCategory : Self.commentCategory }
    static let messageCategory = "genos.message"
    static let commentCategory = "genos.comment"
}

/// The words of a notification, as genos-api sealed them for this phone (`app_push_message.py`).
struct PushWords: Decodable, Equatable {
    let title: String
    let subtitle: String
    let body: String
    let url: String
    let category: String
    /// The id of the team it is about. An older server does not say it.
    let team: String?
    // What the notification's picture is picked by. A server from before says none of them.
    /// The id of the person who did it.
    var who: String?
    /// `claude` or `chatgpt`, when it was done with that app.
    var app: String?
    /// 1 for what was written to people: a message, a comment, a mention.
    var direct: Int?
    /// Only for what this person can answer. A server from before says nothing of it.
    var reply: PushReply?
    /// The same for what is answered with a comment on a task.
    var commentReply: PushReply?
}

/// Opens the sealed part of a notification. Apple carries it and cannot read it.
enum PushSeal {
    static let context = Data("genos.push.v1".utf8)

    /// `genos` is the payload's own part: `{v: 1, sealed: base64(nonce, ciphertext, tag)}`.
    /// Nil for anything else, a changed one and one sealed with another key included.
    static func open(_ genos: Any?, key: Data) -> PushWords? {
        open(genos, key: key, as: context).flatMap {
            try? JSONDecoder().decode(PushWords.self, from: $0)
        }
    }

    /// What was sealed. `context` says what kind of thing it is: one is never taken for another.
    static func open(_ genos: Any?, key: Data, as context: Data) -> Data? {
        guard key.count == 32,
            let part = genos as? [String: Any],
            (part["v"] as? NSNumber)?.intValue == 1,
            let text = part["sealed"] as? String,
            let sealed = Data(base64Encoded: text),
            let box = try? AES.GCM.SealedBox(combined: sealed)
        else { return nil }
        return try? AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: context)
    }
}
