import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Moves one file between the device and a server, in small pieces, so its size does not matter
/// for memory. The session goes to the address it was given for and to no other: a redirect is an
/// answer here, not something to follow. Nothing is written to a cache or to the system's folder for
/// unfinished downloads, where a sign-out would not find it, and there are no cookies.
///
/// Only Foundation is used, so `scripts/test-transfer.sh` can try it on Linux.
final class Transfer: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    enum Problem: String {
        case cancelled, network, tooLarge = "too-large", disk
    }

    struct Answer {
        var status = 0
        var problem: Problem?
    }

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

    /// Saves what the address answers at `destination`, unless it is more than `most` bytes.
    func download(_ request: URLRequest, to destination: URL, most: Int64) {
        self.destination = destination
        self.most = most
        start { $0.dataTask(with: request) }
    }

    private func start(_ make: (URLSession) -> URLSessionTask) {
        lock.lock()
        defer { lock.unlock() }
        if cancelled { return onEnd(Answer(problem: .cancelled)) }
        let session = URLSession(
            configuration: Transfer.configuration(), delegate: self, delegateQueue: nil)
        let task = make(session)
        self.task = task
        task.resume()
        // Lets go of this object once the task has ended.
        session.finishTasksAndInvalidate()
    }

    func cancel() {
        lock.lock()
        defer { lock.unlock() }
        cancelled = true
        // The task and not its session: Apple's no longer listens once it was told to finish.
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
        answer.status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200...299).contains(answer.status) else { return completionHandler(.cancel) }
        if response.expectedContentLength > most {
            answer.problem = .tooLarge
            return completionHandler(.cancel)
        }
        guard let destination else { return completionHandler(.allow) }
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
        // An answer other than a file was cut off here, which is no problem of the connection.
        let refused = answer.status != 0 && !(200...299).contains(answer.status)
        if let error, answer.problem == nil, !refused {
            let code = (error as? URLError)?.code
            answer.problem = code == .cancelled ? .cancelled : .network
        }
        do {
            try file?.close()
        } catch {
            answer.problem = answer.problem ?? .disk
        }
        if answer.problem != nil, let destination { try? FileManager.default.removeItem(at: destination) }
        onEnd(answer)
    }
}
