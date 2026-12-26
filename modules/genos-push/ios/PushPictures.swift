import CryptoKit
import UIKit

/// The pictures a notification can show of who did it. Faces are copies the app makes, of pictures
/// it has shown, in the folder it shares with its notification extension: the extension asks no
/// server, so a notification is never later for its picture. The AI apps' marks lie in the
/// extension itself.
enum PushPictures {
    /// The side of a kept face, in pixels.
    private static let side: CGFloat = 192

    private static var folder: URL? {
        guard let group = PushKey.group else { return nil }
        return FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("faces", isDirectory: true)
    }

    private static var removal: PushRemoval? { folder.map { PushRemoval(folder: $0) } }

    /// Named by a digest: what the server says of a person never becomes a path.
    private static func file(_ userId: String) -> URL? {
        let name = SHA256.hash(data: Data(userId.utf8)).map { String(format: "%02x", $0) }.joined()
        return folder?.appendingPathComponent("\(name).png")
    }

    /// Keeps a small copy of a person's picture. What is no picture is left out.
    static func keep(_ userId: String, from source: URL) {
        // What should have been deleted goes before anything new is kept.
        guard !userId.isEmpty, let folder, removal?.finish() != false, let target = file(userId),
            let picture = UIImage(contentsOfFile: source.path), picture.size.width > 0,
            picture.size.height > 0
        else { return }
        // Filled to the square, as the app's round pictures are.
        let scale = max(side / picture.size.width, side / picture.size.height)
        let drawn = CGSize(width: picture.size.width * scale, height: picture.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(
            size: CGSize(width: side, height: side), format: format
        ).pngData { _ in
            picture.draw(
                in: CGRect(
                    x: (side - drawn.width) / 2, y: (side - drawn.height) / 2,
                    width: drawn.width, height: drawn.height))
        }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        // In no backup: they are copies, of other people.
        var kept = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try? kept.setResourceValues(values)
        // Readable while the phone is locked, once it was unlocked after a start.
        try? small.write(
            to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Deletes every copy. False when they would not go: that is tried again later.
    @discardableResult
    static func forget() -> Bool { removal?.remove() ?? true }

    /// Deletes what could not be deleted before.
    static func finishForgetting() { removal?.finish() }

    /// The AI app's mark when one did it, else the face kept of the person. Nil with neither.
    static func picture(for words: PushWords) -> Data? {
        if let app = words.app {
            // Only the two marks the app has.
            guard app == "claude" || app == "chatgpt",
                let mark = Bundle.main.url(forResource: "mark-\(app)", withExtension: "png")
            else { return nil }
            return try? Data(contentsOf: mark)
        }
        guard let who = words.who, let face = file(who) else { return nil }
        return try? Data(contentsOf: face)
    }
}
