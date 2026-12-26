import Foundation

/// What another app shared, as it lies in its folder.
struct SharedItem: Codable, Equatable {
    struct File: Codable, Equatable {
        /// Within the folder.
        let path: String
        let name: String
        let mime: String
    }

    var text = ""
    /// The address of a page, and nothing but `http` and `https`.
    var link = ""
    var files: [File] = []
    /// What could not be read.
    var missed = 0
    /// In milliseconds.
    var at: Double = 0

    var isEmpty: Bool { text.isEmpty && link.isEmpty && files.isEmpty }
}

/// Where the share extension puts what was shared and the app takes it out: one folder for each
/// time, in the container both may use. The extension knows nobody's sign-in and sends nothing.
///
/// Only Foundation is used, so `scripts/test-share.sh` can try it on Linux.
struct ShareInbox {
    /// Nobody waits longer to finish a share. What is left behind goes.
    static let longest: Double = 24 * 60 * 60 * 1000
    private static let part = "part"
    private static let list = "item.json"

    let folder: URL

    private var files: FileManager { .default }

    /// A new folder to fill. The app does not see it before `finish`.
    func begin() -> URL? {
        let place = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension(Self.part)
        do {
            try files.createDirectory(at: place, withIntermediateDirectories: true)
        } catch { return nil }
        #if os(iOS)
            var kept = folder
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? kept.setResourceValues(values)
        #endif
        return place
    }

    /// A place for one file, in a folder of its own: two can have the same name.
    func slot(in place: URL, number: Int, name: String) -> (URL, String)? {
        let safe = Self.safe(name)
        let own = place.appendingPathComponent(String(number))
        guard (try? files.createDirectory(at: own, withIntermediateDirectories: true)) != nil else {
            return nil
        }
        return (own.appendingPathComponent(safe), "\(number)/\(safe)")
    }

    /// Whether the app will find it.
    func finish(_ place: URL, with item: SharedItem) -> Bool {
        do {
            let data = try JSONEncoder().encode(item)
            #if os(iOS)
                try data.write(
                    to: place.appendingPathComponent(Self.list),
                    options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            #else
                try data.write(to: place.appendingPathComponent(Self.list), options: .atomic)
            #endif
            try files.moveItem(at: place, to: place.deletingPathExtension())
            return true
        } catch {
            drop(place)
            return false
        }
    }

    func drop(_ place: URL) { try? files.removeItem(at: place) }

    /// Moves the newest one to `target`, which must not be there yet: it is what the person came
    /// with. Nil when none is newer than `last`. Those before it stay until they are asked for.
    /// Old ones and what the extension did not finish are deleted on the way.
    func take(to target: URL, after last: Double = 0, now: Double) -> SharedItem? {
        let places =
            (try? files.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        var waiting: [(URL, SharedItem)] = []
        for place in places {
            if place.pathExtension == Self.part {
                // One of this moment is still being filled.
                let made = (try? files.attributesOfItem(atPath: place.path))?[.modificationDate]
                let age = now - ((made as? Date)?.timeIntervalSince1970 ?? 0) * 1000
                if age > Self.longest { drop(place) }
                continue
            }
            guard let data = try? Data(contentsOf: place.appendingPathComponent(Self.list)),
                let item = try? JSONDecoder().decode(SharedItem.self, from: data),
                now - item.at < Self.longest
            else {
                drop(place)
                continue
            }
            if item.at > last { waiting.append((place, item)) }
        }
        guard let (place, item) = waiting.max(by: { $0.1.at < $1.1.at }) else { return nil }
        do {
            try files.createDirectory(
                at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try files.moveItem(at: place, to: target)
            return item
        } catch {
            return nil
        }
    }

    /// Whether nothing is there any more.
    @discardableResult
    func clear() -> Bool {
        try? files.removeItem(at: folder)
        return !files.fileExists(atPath: folder.path)
    }

    /// A name another app gave never leads out of its folder.
    static func safe(_ name: String) -> String {
        let plain = name
            .components(separatedBy: CharacterSet(charactersIn: "/\\:").union(.controlCharacters))
            .joined(separator: "-")
            .trimmingCharacters(in: CharacterSet(charactersIn: " ."))
        guard plain.utf8.count > 200 else { return plain.isEmpty ? "file" : plain }
        // The file system takes 255 bytes, and the ending says what it is.
        let ending = (plain as NSString).pathExtension
        var stem = (plain as NSString).deletingPathExtension
        while stem.utf8.count > 180 { stem.removeLast() }
        return ending.isEmpty || ending.utf8.count > 16 ? stem : "\(stem).\(ending)"
    }

    /// What was shared as words. A page comes with its name and its address, some apps put the
    /// address into the words too: then it stands there once.
    static func words(_ given: [String], link: String) -> String {
        var parts: [String] = []
        for one in given {
            var text = one
            if !link.isEmpty {
                // Only where it stands alone: another address can begin with it.
                let alone = "(?<!\\S)\(NSRegularExpression.escapedPattern(for: link))(?!\\S)"
                text = text.replacingOccurrences(of: alone, with: "", options: .regularExpression)
            }
            text = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty, !parts.contains(text) { parts.append(text) }
        }
        return parts.joined(separator: "\n")
    }
}
