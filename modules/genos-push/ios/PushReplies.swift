import Foundation
#if canImport(FoundationNetworking)
    import FoundationNetworking
#endif

/// An answer that was typed in a notification.
struct PushAnswer: Codable, Equatable {
    let reply: PushReply
    /// The team it is about, when the notification said it.
    let team: String?
    /// Where the notification leads.
    let url: String
    let text: String
    /// When it was written, in milliseconds.
    let at: Double

    /// The server writes the message as the person whose phone this is. No sign-in goes with it:
    /// the pass is for this one message.
    static func request(to server: String, for answer: PushAnswer) -> URLRequest? {
        guard !server.isEmpty, let url = URL(string: "\(server)/api/v2/app/push/reply/"),
            let body = try? JSONSerialization.data(
                withJSONObject: ["pass": answer.reply.pass, "text": answer.text])
        else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 12)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }
}

/// The answers the server does not have yet, one file for each. What is typed is kept before it is
/// sent, so it is not lost when the network or the app goes away.
///
/// Only Foundation is used, so `scripts/test-push-seal.sh` can try it on Linux.
struct PushReplies {
    let folder: URL

    /// Nil for what is no id: it becomes a path.
    private func file(_ id: String) -> URL? {
        UUID(uuidString: id) == nil ? nil : folder.appendingPathComponent("\(id).json")
    }

    /// Whether it is on the phone now.
    func keep(_ answer: PushAnswer) -> Bool {
        guard let file = file(answer.reply.id), let data = try? JSONEncoder().encode(answer)
        else { return false }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            #if os(iOS)
                var kept = folder
                var values = URLResourceValues()
                values.isExcludedFromBackup = true
                try? kept.setResourceValues(values)
                // Readable while the phone is locked: it may be locked again before this is sent.
                try data.write(
                    to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            #else
                try data.write(to: file, options: .atomic)
            #endif
            return true
        } catch {
            return false
        }
    }

    /// The earliest first.
    func all() -> [PushAnswer] {
        let files =
            (try? FileManager.default.contentsOfDirectory(
                at: folder, includingPropertiesForKeys: nil)) ?? []
        return files
            .filter { $0.pathExtension == "json" }
            .compactMap { try? JSONDecoder().decode(PushAnswer.self, from: Data(contentsOf: $0)) }
            .sorted { $0.at < $1.at }
    }

    func has(_ id: String) -> Bool {
        file(id).map { FileManager.default.fileExists(atPath: $0.path) } ?? false
    }

    /// Whether it is gone.
    @discardableResult
    func remove(_ id: String) -> Bool {
        guard let file = file(id) else { return false }
        try? FileManager.default.removeItem(at: file)
        return !has(id)
    }

    /// Whether they are all gone.
    @discardableResult
    func clear() -> Bool {
        try? FileManager.default.removeItem(at: folder)
        return !FileManager.default.fileExists(atPath: folder.path)
    }
}
