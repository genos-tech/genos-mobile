import Foundation

/// Deletes a folder, and remembers one that would not go, also over a start of the app, until it is
/// gone. The note of it is a file beside the folder.
struct PushRemoval {
    let folder: URL
    var delete: (URL) throws -> Void = { try FileManager.default.removeItem(at: $0) }

    private var note: URL { folder.appendingPathExtension("remove") }

    /// Whether the folder is gone.
    @discardableResult
    func remove() -> Bool {
        // Noted first: the app can end in the middle.
        try? FileManager.default.createDirectory(
            at: note.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? Data().write(to: note)
        // Whether or not it could be noted.
        return attempt()
    }

    /// Tries again what is owed. Whether nothing is.
    @discardableResult
    func finish() -> Bool {
        FileManager.default.fileExists(atPath: note.path) ? attempt() : true
    }

    private func attempt() -> Bool {
        let files = FileManager.default
        do { try delete(folder) } catch {
            // One that was never there is gone, too.
            if files.fileExists(atPath: folder.path) { return false }
        }
        try? files.removeItem(at: note)
        return true
    }
}
