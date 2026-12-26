import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Moves one file between the device and a server, in small pieces, so its size does not matter
/// for memory. A transfer goes to the address it was given for and to no other: a redirect is an
/// answer here, not something to follow. Nothing is written to a cache or to the system's folder for
/// unfinished downloads, where a sign-out would not find it, and there are no cookies.
///
/// Downloads share one session, and so a connection to the server. An upload has a session of its
/// own: sent over a kept connection that the server has since closed, it would fail, and the
/// system does not send an upload again by itself.
///
/// Only Foundation is used, so `scripts/test-transfer.sh` can try it on Linux.
final class Transfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    enum Problem: String {
        case cancelled, network, tooLarge = "too-large", disk, missing
    }

    struct Answer {
        var status = 0
        var problem: Problem?
        /// What the server said to an upload.
        var body = Data()
        /// For a download, what our server says it sent: its `X-Media-Variant`, or empty.
        var variant = ""
    }
    /// The answer to an upload is a few words. More than this is not from our server.
    private static let mostSaid = 64 * 1024

    private let onProgress: (Double) -> Void
    private let onEnd: (Answer) -> Void
    /// For what `cancel` touches: it can be called from anywhere, also before the start.
    private let lock = NSLock()
    private var task: URLSessionTask?
    private var cancelled = false
    private var answer = Answer()
    private var lastProgress = Date.distantPast

    private var destination: URL?
    private var most: Int64 = 0
    private var file: FileHandle?
    private var received: Int64 = 0
    /// The form that is being sent, deleted at the end.
    private var form: URL?

    init(onProgress: @escaping (Double) -> Void, onEnd: @escaping (Answer) -> Void) {
        self.onProgress = onProgress
        self.onEnd = onEnd
    }

    static func configuration() -> URLSessionConfiguration {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCredentialStorage = nil
        // Without a single byte for this long, the connection is gone.
        configuration.timeoutIntervalForRequest = 60
        return configuration
    }

    private static let downloads = Downloads()
    private static let shared = URLSession(
        configuration: configuration(), delegate: downloads, delegateQueue: nil)

    /// Saves what the address answers at `destination`, unless it is more than `most` bytes.
    func download(_ request: URLRequest, to destination: URL, most: Int64) {
        self.destination = destination
        self.most = most
        start(alone: false) { $0.dataTask(with: request) }
    }

    /// Sends the file as the field `field` of a form, after `fields`. The form is put together next
    /// to the file, in `form`, piece by piece.
    func upload(
        _ request: URLRequest, from source: URL, name: String, mime: String, form: URL,
        field: String = "file", fields: [String: String] = [:]
    ) {
        self.form = form
        let boundary = "genos-\(UUID().uuidString)"
        do {
            guard FileManager.default.fileExists(atPath: source.path) else {
                return end(with: .missing)
            }
            try Transfer.write(
                to: form, source: source, name: name, mime: mime, boundary: boundary,
                field: field, fields: fields)
        } catch {
            return end(with: .disk)
        }
        var request = request
        request.httpMethod = "POST"
        request.setValue(
            "multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        start(alone: true) { $0.uploadTask(with: request, fromFile: form) }
    }

    private static func write(
        to form: URL, source: URL, name: String, mime: String, boundary: String,
        field: String, fields: [String: String]
    ) throws {
        // A name or a type cannot end its line or its quotes, and so not add a field of its own.
        let safe = { (text: String) in
            text.replacingOccurrences(of: "\\", with: "_")
                .replacingOccurrences(of: "\"", with: "%22")
                .components(separatedBy: .controlCharacters.union(.newlines)).joined()
        }
        try Data().write(to: form)
        let output = try FileHandle(forWritingTo: form)
        defer { try? output.close() }
        let input = try FileHandle(forReadingFrom: source)
        defer { try? input.close() }
        for (key, value) in fields.sorted(by: { $0.key < $1.key }) {
            let line = value.components(separatedBy: .controlCharacters.union(.newlines)).joined()
            try output.write(
                contentsOf: Data(
                    "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(safe(key))\"\r\n\r\n\(line)\r\n"
                        .utf8))
        }
        let head = """
            --\(boundary)\r
            Content-Disposition: form-data; name="\(safe(field))"; filename="\(safe(name))"\r
            Content-Type: \(safe(mime))\r
            \r

            """
        try output.write(contentsOf: Data(head.utf8))
        while try autoreleasing({
            guard let piece = try input.read(upToCount: 1024 * 1024), !piece.isEmpty else {
                return false
            }
            try output.write(contentsOf: piece)
            return true
        }) {}
        try output.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
    }

    /// On Apple's systems each piece gives its memory back at once.
    private static func autoreleasing(_ work: () throws -> Bool) throws -> Bool {
        #if canImport(ObjectiveC)
        return try autoreleasepool(invoking: work)
        #else
        return try work()
        #endif
    }

    /// Without having started.
    private func end(with problem: Problem) {
        if let form { try? FileManager.default.removeItem(at: form) }
        onEnd(Answer(problem: problem))
    }

    private func start(alone: Bool, _ make: (URLSession) -> URLSessionTask) {
        lock.lock()
        defer { lock.unlock() }
        if cancelled { return end(with: .cancelled) }
        let session =
            alone
            ? URLSession(
                configuration: Transfer.configuration(), delegate: self, delegateQueue: nil)
            : Transfer.shared
        let task = make(session)
        self.task = task
        if !alone { Transfer.downloads.add(self, for: task) }
        task.resume()
        // Lets go of this object once the task has ended.
        if alone { session.finishTasksAndInvalidate() }
    }

    func cancel() {
        lock.lock()
        defer { lock.unlock() }
        cancelled = true
        // The task and not its session: others may be using it, and Apple's no longer listens once
        // it was told to finish.
        task?.cancel()
    }

    private func report(_ done: Int64, of total: Int64) {
        guard total > 0, Date().timeIntervalSince(lastProgress) >= 0.1 else { return }
        lastProgress = Date()
        onProgress(min(1, Double(done) / Double(total)))
    }

    // MARK: - URLSession

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        let http = response as? HTTPURLResponse
        answer.status = http?.statusCode ?? 0
        answer.variant = http?.value(forHTTPHeaderField: "X-Media-Variant") ?? ""
        if form != nil { return completionHandler(.allow) }
        guard (200...299).contains(answer.status) else { return completionHandler(.cancel) }
        if response.expectedContentLength > most {
            answer.problem = .tooLarge
            return completionHandler(.cancel)
        }
        guard let destination else { return completionHandler(.cancel) }
        do {
            try Data().write(to: destination)
            file = try FileHandle(forWritingTo: destination)
            completionHandler(.allow)
        } catch {
            answer.problem = .disk
            completionHandler(.cancel)
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        if form != nil {
            if answer.body.count + data.count <= Transfer.mostSaid { answer.body.append(data) }
            return
        }
        guard answer.problem == nil, let file else { return }
        received += Int64(data.count)
        do {
            if received > most {
                answer.problem = .tooLarge
            } else {
                try file.write(contentsOf: data)
            }
        } catch {
            answer.problem = .disk
        }
        guard answer.problem == nil else { return dataTask.cancel() }
        report(received, of: dataTask.response?.expectedContentLength ?? 0)
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?
    ) {
        if error != nil, answer.problem == nil {
            lock.lock()
            let cancelled = self.cancelled
            lock.unlock()
            // A refusal is no problem of the connection: a download is cut off here then, and an
            // upload by the server, which may not wait for all of it.
            let refused = answer.status != 0 && !(200...299).contains(answer.status)
            if cancelled { answer.problem = .cancelled } else if !refused { answer.problem = .network }
        }
        do {
            try file?.close()
        } catch {
            answer.problem = answer.problem ?? .disk
        }
        if answer.problem != nil, let destination { try? FileManager.default.removeItem(at: destination) }
        if let form { try? FileManager.default.removeItem(at: form) }
        onEnd(answer)
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64,
        totalBytesExpectedToSend: Int64
    ) {
        if form != nil { report(totalBytesSent, of: totalBytesExpectedToSend) }
    }
}

/// The delegate of the session the downloads share: it hands what it hears of a task to the
/// `Transfer` the task is for.
private final class Downloads: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var transfers: [Int: Transfer] = [:]

    func add(_ transfer: Transfer, for task: URLSessionTask) {
        lock.lock()
        defer { lock.unlock() }
        transfers[task.taskIdentifier] = transfer
    }

    private func transfer(_ task: URLSessionTask, last: Bool = false) -> Transfer? {
        lock.lock()
        defer { lock.unlock() }
        let number = task.taskIdentifier
        return last ? transfers.removeValue(forKey: number) : transfers[number]
    }

    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    func urlSession(
        _ session: URLSession,
        dataTask: URLSessionDataTask,
        didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        guard let transfer = transfer(dataTask) else { return completionHandler(.cancel) }
        transfer.urlSession(
            session, dataTask: dataTask, didReceive: response, completionHandler: completionHandler)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        transfer(dataTask)?.urlSession(session, dataTask: dataTask, didReceive: data)
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?
    ) {
        transfer(task, last: true)?.urlSession(session, task: task, didCompleteWithError: error)
    }
}
