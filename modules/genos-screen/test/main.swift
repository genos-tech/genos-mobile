import Foundation

#if canImport(Glibc)
    import Glibc
#endif

var failed = 0
func check(_ what: String, _ ok: Bool) {
    print(ok ? "ok   \(what)" : "FAIL \(what)")
    if !ok { failed += 1 }
}

/// The app's end of the line, which reads as the media library does (`LKRNScreenCapturer.m`): 10 KB
/// at most, and then as much as the message still lacks.
final class App {
    let path: String
    private var server: Int32 = -1
    private var client: Int32 = -1

    init(_ path: String) { self.path = path }

    func open() {
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: path.utf8) }
        #if canImport(Glibc)
            server = socket(AF_UNIX, Int32(SOCK_STREAM.rawValue), 0)
        #else
            server = socket(AF_UNIX, SOCK_STREAM, 0)
        #endif
        unlink(path)
        let size = socklen_t(MemoryLayout<sockaddr_un>.size)
        _ = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(server, $0, size) }
        }
        listen(server, 1)
    }

    func take() { client = accept(server, nil, nil) }

    /// The header, and the body. Nil when a message ran into the next.
    func read() -> (header: String, body: Data)? {
        var all = Data()
        var most = 10 * 1024
        let gap = Data("\r\n\r\n".utf8)
        while true {
            var part = [UInt8](repeating: 0, count: most)
            let count = recv(client, &part, most, 0)
            guard count > 0 else { return nil }
            all.append(contentsOf: part[0..<count])
            guard let end = all.range(of: gap) else { continue }
            let header = String(decoding: all[..<end.lowerBound], as: UTF8.self)
            let length = header.components(separatedBy: "\r\n")
                .first { $0.hasPrefix("Content-Length: ") }
                .flatMap { Int($0.dropFirst("Content-Length: ".count)) }
            guard let length else { return nil }
            let missing = length - (all.count - end.upperBound)
            if missing < 0 { return nil }
            if missing == 0 { return (header, Data(all[end.upperBound...])) }
            most = min(missing, 10 * 1024)
        }
    }

    func hangUp() {
        shutdown(client, Int32(SHUT_RDWR))
        close(client)
        close(server)
    }
}

let path = FileManager.default.temporaryDirectory.appendingPathComponent("rtc_SSFD").path
func wait(_ what: DispatchSemaphore, _ seconds: Double = 3) -> Bool {
    what.wait(timeout: .now() + seconds) == .success
}

let app = App(path)
let line = ScreenLine()
let opened = DispatchSemaphore(value: 0)
let ended = DispatchSemaphore(value: 0)
var isOpen = false
line.onEnd = { ended.signal() }
unlink(path)
line.open(path, within: 5) {
    isOpen = $0
    opened.signal()
}
check("nothing is sent before the app is there", !line.isFree)
usleep(400_000)
app.open()
check("it waits for the app", wait(opened) && isOpen)
app.take()

// Smaller than one reading, and larger than many.
let small = Data((0..<300).map { UInt8($0 % 251) })
let large = Data((0..<400_000).map { UInt8($0 % 249) })
for (jpeg, width) in [(small, 738), (small, 740), (large, 742)] {
    while !line.isFree { usleep(1000) }
    line.send(ScreenMessage(jpeg: jpeg, width: width, height: 1600, orientation: 6))
    let read = app.read()
    check(
        "the app reads a picture of \(jpeg.count) bytes", read?.body.prefix(jpeg.count) == jpeg)
    check(
        "with its size and how it is turned",
        read?.header.contains("Buffer-Width: \(width)\r\nBuffer-Height: 1600\r\nBuffer-Orientation: 6")
            == true && read?.header.hasPrefix("HTTP/1.1 200 OK\r\n") == true)
}
app.hangUp()
check("it hears that the app has closed it", wait(ended))
check("and sends nothing any more", !line.isFree)

let alone = ScreenLine()
var gaveUp = false
let done = DispatchSemaphore(value: 0)
unlink(path)
alone.open(path, within: 0.5) {
    gaveUp = !$0
    done.signal()
}
check("without a call it gives up", wait(done) && gaveUp)

check("an iPhone's screen is made smaller", ScreenSize.fit(1179, 2556) == (738, 1600))
check("also on its side", ScreenSize.fit(2556, 1179) == (1600, 738))
check("a small one stays, with even sides", ScreenSize.fit(751, 1335) == (750, 1334))
exit(failed == 0 ? 0 : 1)
