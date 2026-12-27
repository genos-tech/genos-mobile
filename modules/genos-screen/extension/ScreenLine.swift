import Foundation

#if canImport(Glibc)
    import Glibc
#endif

/// The way of the pictures to the app: a socket in the shared folder, which the app opens once the
/// call takes the screen. One picture at a time; the ones that come meanwhile are left out.
final class ScreenLine {
    private let queue = DispatchQueue(label: "genos.screen.line")
    private let lock = NSLock()
    private var socket: Int32 = -1
    private var busy = false
    private var closed = false
    private var watch: DispatchSourceRead?
    /// The app closed it. Called once, and not after `close()`.
    var onEnd: (() -> Void)?

    /// Tries until the app is there.
    func open(_ path: String, within seconds: TimeInterval, _ then: @escaping (Bool) -> Void) {
        let until = Date().addingTimeInterval(seconds)
        queue.async { self.attempt(path, until, then) }
    }

    private func attempt(_ path: String, _ until: Date, _ then: @escaping (Bool) -> Void) {
        guard !isClosed else { return }
        if let opened = Self.connect(path) {
            lock.lock()
            socket = opened
            lock.unlock()
            listen(opened)
            return then(true)
        }
        guard Date() < until else { return then(false) }
        queue.asyncAfter(deadline: .now() + 0.25) { self.attempt(path, until, then) }
    }

    private static func connect(_ path: String) -> Int32? {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let room = MemoryLayout.size(ofValue: address.sun_path)
        guard path.utf8.count < room else { return nil }
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: path.utf8) }
        #if canImport(Glibc)
            let made = Glibc.socket(AF_UNIX, Int32(SOCK_STREAM.rawValue), 0)
        #else
            let made = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
            // Written to after the app closed it, it says so, and does not end the extension.
            var on: Int32 = 1
            setsockopt(made, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        #endif
        guard made >= 0 else { return nil }
        // An app that takes nothing any more is gone.
        var patience = timeval(tv_sec: 3, tv_usec: 0)
        setsockopt(
            made, SOL_SOCKET, SO_SNDTIMEO, &patience, socklen_t(MemoryLayout<timeval>.size))
        let size = socklen_t(MemoryLayout<sockaddr_un>.size)
        let done = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                #if canImport(Glibc)
                    Glibc.connect(made, $0, size)
                #else
                    Darwin.connect(made, $0, size)
                #endif
            }
        }
        if done == 0 { return made }
        shut(made)
        return nil
    }

    private static func shut(_ socket: Int32) {
        #if canImport(Glibc)
            _ = Glibc.close(socket)
        #else
            _ = Darwin.close(socket)
        #endif
    }

    /// The app says nothing on it, so what comes is its end.
    private func listen(_ opened: Int32) {
        let source = DispatchSource.makeReadSource(fileDescriptor: opened, queue: .global())
        source.setEventHandler { [weak self] in
            var byte: UInt8 = 0
            if recv(opened, &byte, 1, Int32(MSG_DONTWAIT)) == 0 { self?.end() }
        }
        source.setCancelHandler { Self.shut(opened) }
        watch = source
        source.resume()
    }

    private var isClosed: Bool {
        lock.lock()
        defer { lock.unlock() }
        return closed
    }

    /// Whether a picture would be sent now: only then is it worth making one.
    var isFree: Bool {
        lock.lock()
        defer { lock.unlock() }
        return socket >= 0 && !busy && !closed
    }

    func send(_ message: ScreenMessage) {
        lock.lock()
        let to = socket
        let free = to >= 0 && !busy && !closed
        if free { busy = true }
        lock.unlock()
        guard free else { return }
        queue.async {
            let sent = Self.write(message.bytes, to: to)
            self.lock.lock()
            self.busy = false
            self.lock.unlock()
            if !sent { self.end() }
        }
    }

    private static func write(_ bytes: Data, to socket: Int32) -> Bool {
        bytes.withUnsafeBytes { all in
            var done = 0
            while done < all.count {
                #if canImport(Glibc)
                    let count = Glibc.send(
                        socket, all.baseAddress! + done, all.count - done, Int32(MSG_NOSIGNAL))
                #else
                    let count = Darwin.send(socket, all.baseAddress! + done, all.count - done, 0)
                #endif
                if count < 0, errno == EINTR { continue }
                guard count > 0 else { return false }
                done += count
            }
            return true
        }
    }

    private func end() {
        if finish() { onEnd?() }
    }

    func close() {
        _ = finish()
    }

    /// False when it was closed before.
    private func finish() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        guard !closed else { return false }
        closed = true
        // The source closes the socket once nothing reads from it.
        watch?.cancel()
        watch = nil
        return true
    }
}
