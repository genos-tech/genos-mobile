import Foundation
#if canImport(FoundationNetworking)
    import FoundationNetworking
#endif

/// Who calls and into which chat, as genos-api sealed it for this phone (`compose_ring`).
struct RingWords: Decodable, Equatable {
    /// Who calls.
    let name: String
    /// The chat's name. Empty in a direct message.
    let chat: String
    let huddle: String
    let channel: String
    /// Where the call's notification leads: by it that is found.
    let url: String
    /// Lets the phone ask what became of this one call, and decline it.
    let pass: String

    static let context = Data("genos.ring.v1".utf8)
    /// It rings this long, as everywhere in Genos.
    static let seconds: TimeInterval = 30

    static func open(_ genos: Any?, key: Data) -> RingWords? {
        PushSeal.open(genos, key: key, as: context).flatMap {
            try? JSONDecoder().decode(RingWords.self, from: $0)
        }
    }

    /// The line on the call screen.
    var title: String { chat.isEmpty ? name : "\(name) · \(chat)" }

    /// No sign-in goes with it: the pass is for this one call.
    func request(to server: String, decline: Bool = false) -> URLRequest? {
        guard !server.isEmpty, let url = URL(string: "\(server)/api/v2/app/push/ring/") else {
            return nil
        }
        var said: [String: Any] = ["pass": pass]
        if decline { said["decline"] = true }
        guard let body = try? JSONSerialization.data(withJSONObject: said) else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 5)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }
}

/// What the server says of a call. Nil: it said nothing that is known here, so it rings on.
enum RingState: String {
    case rings, answered, declined, over

    static func read(_ body: Data) -> RingState? {
        let said = try? JSONSerialization.jsonObject(with: body) as? [String: Any]
        return (said?["state"] as? String).flatMap(RingState.init)
    }
}
