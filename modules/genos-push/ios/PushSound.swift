import Foundation

/// The sound of a notification on this phone. The sounds are files in the app (`sounds.json` lists
/// them); the one chosen is kept in the folder the app shares with its notification extension, so
/// the server is not asked and does not know.
enum PushSound {
    /// The choice that leaves a notification's sound as iOS has it.
    static let system = "default"
    private static let kept = "notification-sound"

    /// The build's own default (`sounds.json`), from the Info.plist of the app and of the extension.
    static var standard: String? {
        Bundle.main.object(forInfoDictionaryKey: "GenosSoundDefault") as? String
    }

    /// The file a notification plays. Nil: it stays as it arrived, which also leaves a silent one
    /// silent and a call as it rings.
    static func file(chosen: String?, standard: String?, sounds: Bool, category: String) -> String? {
        guard sounds, category != "huddle_ring", let id = chosen ?? standard, id != system else {
            return nil
        }
        return "\(id).wav"
    }

    /// What the person chose. Nil when they never did: then the build's default counts, also a
    /// later one.
    static func chosen(in folder: URL?) -> String? {
        guard let folder,
            let id = try? String(contentsOf: folder.appendingPathComponent(kept), encoding: .utf8),
            !id.isEmpty
        else { return nil }
        return id
    }

    /// False when it could not be kept.
    static func choose(_ id: String, in folder: URL?) -> Bool {
        guard let folder else { return false }
        let file = folder.appendingPathComponent(kept)
        return (try? Data(id.utf8).write(to: file, options: .atomic)) != nil
    }
}
