import Foundation
import UniformTypeIdentifiers

/// Reads what another app hands over and copies it into the shared folder.
enum SharedParts {
    /// As many files as one message takes.
    private static let most = 10

    private static var inbox: ShareInbox? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "GenosShareGroup") as? String
        else { return nil }
        return FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: group)
            .map { ShareInbox(folder: $0.appendingPathComponent("shared", isDirectory: true)) }
    }

    /// Whether there was something to keep. Nil when it could not be kept.
    static func keep(_ given: [Any]) async -> Bool? {
        guard let inbox, let place = inbox.begin() else { return nil }
        var item = SharedItem(at: Date().timeIntervalSince1970 * 1000)
        var words: [String] = []
        var number = 0
        for one in given.compactMap({ $0 as? NSExtensionItem }) {
            if let said = one.attributedContentText?.string { words.append(said) }
            // One after the other: a film can be large.
            for provider in one.attachments ?? [] {
                if isLink(provider) {
                    guard let url = await object(URL.self, of: provider) else { continue }
                    if ["http", "https"].contains(url.scheme?.lowercased() ?? "") {
                        if item.link.isEmpty { item.link = url.absoluteString }
                    } else {
                        words.append(url.absoluteString)
                    }
                } else if isWords(provider) {
                    if let text = await object(String.self, of: provider) { words.append(text) }
                } else if number < most,
                    let file = await copy(provider, number: number, into: place, of: inbox)
                {
                    item.files.append(file)
                    number += 1
                } else {
                    item.missed += 1
                }
            }
        }
        item.text = ShareInbox.words(words, link: item.link)
        guard !item.isEmpty else {
            inbox.drop(place)
            return item.missed > 0 ? nil : false
        }
        return inbox.finish(place, with: item) ? true : nil
    }

    private static func has(_ provider: NSItemProvider, _ type: UTType) -> Bool {
        provider.hasItemConformingToTypeIdentifier(type.identifier)
    }

    /// The address of a page, and not where a file lies.
    private static func isLink(_ provider: NSItemProvider) -> Bool {
        has(provider, .url) && !has(provider, .fileURL)
    }

    /// Words that were chosen, and not a text that is a file.
    private static func isWords(_ provider: NSItemProvider) -> Bool {
        has(provider, .text) && !has(provider, .fileURL)
            && (provider.suggestedName as NSString?)?.pathExtension.isEmpty != false
            && provider.canLoadObject(ofClass: String.self)
    }

    private static func object<Kind: _ObjectiveCBridgeable>(
        _ kind: Kind.Type, of provider: NSItemProvider
    ) async -> Kind? where Kind._ObjectiveCType: NSItemProviderReading {
        await withCheckedContinuation { done in
            _ = provider.loadObject(ofClass: kind) { value, _ in done.resume(returning: value) }
        }
    }

    /// Nil for what cannot be read, and for a folder.
    private static func copy(
        _ provider: NSItemProvider, number: Int, into place: URL, of inbox: ShareInbox
    ) async -> SharedItem.File? {
        let types = provider.registeredTypeIdentifiers.compactMap { UTType($0) }
        // An address of a file is not the file itself.
        let own = types.filter { !$0.conforms(to: .url) }
        guard let type = own.first(where: { $0.conforms(to: .data) }) ?? own.first else {
            return nil
        }
        return await withCheckedContinuation { done in
            _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { file, _ in
                // The file is there only until this returns.
                done.resume(returning: file.flatMap {
                    keep($0, type: type, provider: provider, number: number, into: place, of: inbox)
                })
            }
        }
    }

    private static func keep(
        _ file: URL, type: UTType, provider: NSItemProvider, number: Int, into place: URL,
        of inbox: ShareInbox
    ) -> SharedItem.File? {
        let isFolder = (try? file.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true
        guard !isFolder else { return nil }
        let ending = file.pathExtension.isEmpty
            ? type.preferredFilenameExtension ?? "" : file.pathExtension
        var name = provider.suggestedName ?? file.lastPathComponent
        if !ending.isEmpty, (name as NSString).pathExtension.lowercased() != ending.lowercased() {
            name += ".\(ending)"
        }
        guard let (target, path) = inbox.slot(in: place, number: number, name: name),
            (try? FileManager.default.copyItem(at: file, to: target)) != nil
        else { return nil }
        let mime = (UTType(filenameExtension: ending) ?? type).preferredMIMEType
        return .init(path: path, name: name, mime: mime ?? "application/octet-stream")
    }
}
