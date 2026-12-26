import ExpoModulesCore

public class GenosSharedInModule: Module {
    /// The group the app shares with its share extension. Nil in a build without one.
    private static var inbox: ShareInbox? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "GenosShareGroup") as? String
        else { return nil }
        return FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: group)
            .map { ShareInbox(folder: $0.appendingPathComponent("shared", isDirectory: true)) }
    }

    public func definition() -> ModuleDefinition {
        Name("GenosSharedIn")

        /// Moves what was shared last into `folder`, a folder that is not there yet. Nil when
        /// nothing waits that is newer than `last`.
        AsyncFunction("take") { (folder: URL, last: Double) -> [String: Any]? in
            let now = Date().timeIntervalSince1970 * 1000
            guard let item = Self.inbox?.take(to: folder, after: last, now: now) else { return nil }
            return [
                "at": item.at,
                "text": item.text, "link": item.link, "missed": item.missed,
                "files": item.files.map { file in
                    [
                        "uri": folder.appendingPathComponent(file.path).absoluteString,
                        "name": file.name, "mime": file.mime,
                    ]
                },
            ]
        }

        /// Whether nothing waits any more.
        AsyncFunction("clear") { () -> Bool in Self.inbox?.clear() ?? true }
    }
}
