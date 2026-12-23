import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Moves one file between the device and a server, in small pieces, so its size does not matter
/// for memory. The session goes to the address it was given for and to no other: a redirect is an
/// answer here, not something to follow. Nothing is written to a cache and there are no cookies.
///
/// Only Foundation is used, so `scripts/test-transfer.sh` can try it on Linux.
final class Transfer: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
    enum Problem: String {
        case cancelled, network, tooLarge = "too-large", disk
    }

    struct Answer {
        var status = 0
        var problem: Problem?
    }

    private let destination: URL
    private let most: Int64
    private let onProgress: (Double) -> Void
    private let onEnd: (Answer) -> Void
    private var session: URLSession?
    private var answer = Answer()
    private var lastProgress = Date.distantPast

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
    init(
        download request: URLRequest,
        to destination: URL,
        most: Int64,
        onProgress: @escaping (Double) -> Void,
        onEnd: @escaping (Answer) -> Void
    ) {
        self.destination = destination
        self.most = most
        self.onProgress = onProgress
        self.onEnd = onEnd
        super.init()
        let session = open()
        session.downloadTask(with: request).resume()
        // Lets go of this object once the task has ended.
        session.finishTasksAndInvalidate()
    }

    private func open() -> URLSession {
        let session = URLSession(
            configuration: Transfer.configuration(), delegate: self, delegateQueue: nil)
        self.session = session
        return session
    }

    func cancel() {
        session?.invalidateAndCancel()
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
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        if max(totalBytesWritten, totalBytesExpectedToWrite) > most {
            answer.problem = .tooLarge
            downloadTask.cancel()
        } else {
            report(totalBytesWritten, of: totalBytesExpectedToWrite)
        }
    }

    func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        // The system deletes the file at `location` as soon as this returns.
        guard let status = (downloadTask.response as? HTTPURLResponse)?.statusCode,
            (200...299).contains(status), answer.problem == nil
        else { return }
        do {
            try? FileManager.default.removeItem(at: destination)
            try FileManager.default.moveItem(at: location, to: destination)
        } catch {
            answer.problem = .disk
        }
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?
    ) {
        answer.status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        if let error, answer.problem == nil {
            let code = (error as? URLError)?.code
            answer.problem = code == .cancelled ? .cancelled : .network
        }
        onEnd(answer)
    }
}
