// Tries `Transfer` and `WebCache` on Linux, where Swift has the same Foundation. Run by `scripts/test-transfer.sh`.
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

setvbuf(stdout, nil, _IONBF, 0)
let base = CommandLine.arguments[1]
let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
var failed = 0

func check(_ what: String, _ right: Bool, _ seen: Any = "") {
    print(right ? "ok   \(what)" : "FAIL \(what): \(seen)")
    if !right { failed += 1 }
}

func request(_ path: String) -> URLRequest {
    var request = URLRequest(url: URL(string: base + path)!)
    request.setValue("Bearer secret", forHTTPHeaderField: "Authorization")
    return request
}

func size(_ file: URL) -> Int? {
    try? Data(contentsOf: file).count
}

func download(
    _ path: String, most: Int64 = 1_000_000, cancelAfter: Double? = nil
) -> (Transfer.Answer, URL, [Double]) {
    let file = folder.appendingPathComponent(UUID().uuidString)
    let done = DispatchSemaphore(value: 0)
    var answer = Transfer.Answer()
    var progress: [Double] = []
    let transfer = Transfer(
        onProgress: { progress.append($0) },
        onEnd: {
            answer = $0
            done.signal()
        })
    if cancelAfter == 0 { transfer.cancel() }
    transfer.download(request(path), to: file, most: most)
    if let cancelAfter, cancelAfter > 0 {
        Thread.sleep(forTimeInterval: cancelAfter)
        transfer.cancel()
    }
    if done.wait(timeout: .now() + 15) == .timedOut { check("\(path) ends", false) }
    return (answer, file, progress)
}

func upload(
    _ path: String, _ name: String = "a.png", size: Int = 3_000_000, cancelAfter: Double? = nil,
    wait: Double = 15, field: String = "file", fields: [String: String] = [:]
) -> (Transfer.Answer, [Double], Bool) {
    let source = folder.appendingPathComponent(UUID().uuidString)
    if size > 0 { try? Data(repeating: 120, count: size).write(to: source) }
    let form = folder.appendingPathComponent("form")
    let done = DispatchSemaphore(value: 0)
    var answer = Transfer.Answer()
    var progress: [Double] = []
    let transfer = Transfer(
        onProgress: { progress.append($0) },
        onEnd: {
            answer = $0
            done.signal()
        })
    transfer.upload(
        request(path), from: source, name: name, mime: "image/png", form: form, field: field,
        fields: fields)
    if let cancelAfter {
        Thread.sleep(forTimeInterval: cancelAfter)
        transfer.cancel()
    }
    if done.wait(timeout: .now() + wait) == .timedOut { check("\(path) ends", false) }
    return (answer, progress, FileManager.default.fileExists(atPath: form.path))
}

do {
    let (answer, progress, left) = upload("/upload", "a\"\r\nX: y\\写真.png")
    let said = String(decoding: answer.body, as: UTF8.self)
    check("a file is sent", answer.status == 201 && said == "{\"said\":\"yes\"}", answer)
    check("and its progress told", progress.allSatisfy { $0 > 0 && $0 <= 1 }, progress)
    check("its form is deleted", !left)
}
do {
    let (answer, _, _) = upload("/upload-refused")
    check("a refusal has its words", answer.status == 413 && !answer.body.isEmpty, answer)
}
do {
    // A route that asks for more than the file, such as a task's.
    let (_, _, left) = upload(
        "/upload-fields", field: "attached_file",
        fields: ["task": "7", "attached_type": "image/png\r\n--x"])
    check("its form is deleted as well", !left)
}
#if canImport(Darwin)
do {
    // Now and then Apple's system does not tell at once that the server hung up, and ends the
    // upload only at the session's own limit: 60 seconds without a byte. It may also tell only
    // that the connection was lost. The message then waits and is sent again later, as after any
    // other loss.
    let (answer, _, left) = upload("/early", size: 80_000_000, wait: 90)
    let right = (answer.status == 404 && answer.problem == nil) || answer.problem == .network
    check("a refusal half way is a refusal", right && !left, answer)
}
#else
// A fault of Swift's Linux networking: when a server answers and hangs up during an upload,
// FoundationNetworking can stop the whole program (`EasyHandle.swift`, "'try!' expression
// unexpectedly raised an error: libcurl.Easy Code=43"), or tell only that the connection was lost.
print("skip a refusal half way: tried with Apple's networking only")
#endif
do {
    let (answer, _, left) = upload("/redirect/307")
    check("an upload goes nowhere else", answer.status == 307 && !left, answer)
}
do {
    let (answer, _, left) = upload("/slow", cancelAfter: 0.3)
    check("an upload is cancelled", answer.problem == .cancelled && !left, answer)
}
do {
    let (answer, _, _) = upload("/upload", size: 0)
    check("a file that is gone is told", answer.problem == .missing, answer)
}

for _ in 1...2 {
    let (answer, file, progress) = download("/file")
    check("a file is saved", answer.status == 200 && size(file) == 300_000, answer)
    check("progress is told", progress.allSatisfy { $0 > 0 && $0 <= 1 }, progress)
    check("and no kind of copy, as the server says none", answer.variant == "", answer)
}
do {
    let (copy, file, _) = download("/file?w=800")
    check("which file the server sent is told", copy.variant == "w800" && size(file) == 13, copy)
}
for status in [301, 302, 303, 307, 308] {
    let (answer, file, _) = download("/redirect/\(status)")
    check("a \(status) is an answer, not a way", answer.status == status && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/never", cancelAfter: 0)
    check("cancelled before the start", answer.problem == .cancelled && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/slow-end", cancelAfter: 0.3)
    check("cancelled half way leaves nothing", answer.problem == .cancelled && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/file", most: 100_000)
    check("a large file is refused", answer.problem == .tooLarge && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/endless", most: 200_000)
    check("one without a size too", answer.problem == .tooLarge && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/missing")
    check("an error page is not saved", answer.status == 404 && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/broken")
    check("half a file is not saved", answer.problem == .network && size(file) == nil, answer)
}
do {
    let (answer, file, _) = download("/slow", cancelAfter: 0.3)
    check("cancelled", answer.problem == .cancelled && size(file) == nil, answer)
}

// Several at once, and one of them given up: each ends for itself.
do {
    let done = DispatchGroup()
    let lock = NSLock()
    var answers: [Int: Transfer.Answer] = [:]
    let files = (0..<6).map { _ in folder.appendingPathComponent(UUID().uuidString) }
    let transfers = files.indices.map { n in
        done.enter()
        return Transfer(
            onProgress: { _ in },
            onEnd: { answer in
                lock.lock()
                answers[n] = answer
                lock.unlock()
                done.leave()
            })
    }
    for (n, transfer) in transfers.enumerated() {
        transfer.download(request(n == 0 ? "/slow" : "/file?w=800"), to: files[n], most: 1_000_000)
    }
    Thread.sleep(forTimeInterval: 0.3)
    transfers[0].cancel()
    check("several at once end", done.wait(timeout: .now() + 15) == .success)
    check("the one given up is cancelled", answers[0]?.problem == .cancelled, answers)
    check("and the others are saved", (1..<6).allSatisfy { size(files[$0]) == 13 }, answers)
}

// The system's web cache, with sessions made as any library makes them.
do {
    let caches = folder.appendingPathComponent("caches")
    let app = "dev.example.app"
    let own = caches.appendingPathComponent(app)
    let places = [folder, FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]]

    /// Whether the words of an answer are in any file, where the system would put them.
    func kept(in places: [URL]) -> Bool {
        let words = Data("words of a chat".utf8)
        // Some of its files hold an answer in base 64, which starts at any of three places.
        let written = (0...2).map { skip in
            Data(Data(words.dropFirst(skip).prefix(12)).base64EncodedString().utf8)
        }
        return places.contains { place in
            let files = FileManager.default.enumerator(at: place, includingPropertiesForKeys: nil)
            return (files?.allObjects as? [URL] ?? []).contains { file in
                guard let data = try? Data(contentsOf: file) else { return false }
                return ([words] + written).contains { data.range(of: $0) != nil }
            }
        }
    }
    func ask(_ path: String) {
        let session = URLSession(configuration: .default)
        let done = DispatchSemaphore(value: 0)
        session.dataTask(with: request(path)) { data, _, _ in
            check("\(path) is answered", data?.isEmpty == false)
            done.signal()
        }.resume()
        if done.wait(timeout: .now() + 15) == .timedOut { check("\(path) ends", false) }
        session.finishTasksAndInvalidate()
    }
    /// The system writes a little later.
    func wait(_ most: Double, until isTrue: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(most)
        while Date() < end {
            if isTrue() { return true }
            Thread.sleep(forTimeInterval: 0.2)
        }
        return isTrue()
    }

    /// Hands the shared cache an answer, as a session does.
    func store() {
        let request = request("/stored")
        let response = HTTPURLResponse(
            url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1",
            headerFields: ["Cache-Control": "public, max-age=3600"])!
        let words = Data("words of a chat".utf8)
        URLCache.shared.storeCachedResponse(
            CachedURLResponse(response: response, data: words), for: request)
    }

    // Without this part the words are found. Otherwise the search below would prove nothing.
    #if canImport(Darwin)
    URLCache.shared = URLCache(memoryCapacity: 1 << 20, diskCapacity: 1 << 26, directory: own)
    ask("/words-to-keep")
    if !wait(20, until: { kept(in: [folder]) }) { print("NOTE an answer to a session was not found") }
    #else
    // A session of this Foundation keeps nothing by itself.
    URLCache.shared = URLCache(
        memoryCapacity: 1 << 20, diskCapacity: 1 << 26, diskPath: own.path)
    ask("/words-to-keep")
    #endif
    store()
    check("a cache that is on is noticed", wait(20) { kept(in: [folder]) })

    // What an earlier version left, and what is not ours to delete.
    for name in ["Cache.db", "Cache.db-wal", "Cache.db-shm", "fsCachedData/1"] {
        for place in [caches, own] {
            let file = place.appendingPathComponent(name)
            try FileManager.default.createDirectory(
                at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("words of a chat".utf8).write(to: file)
        }
    }
    let other = own.appendingPathComponent("com.apple.metal")
    try Data("other".utf8).write(to: other)
    URLCache.shared.removeAllCachedResponses()
    WebCache.turnOff(caches: caches, app: app)
    check("what was left is deleted", wait(5) { !kept(in: [folder]) })
    check("the rest of the folder stays", size(other) == 5)

    for path in ["/words", "/words-to-keep", "/words", "/words-to-keep"] { ask(path) }
    store()
    Thread.sleep(forTimeInterval: 3)
    check("no answer is kept", !kept(in: places))
}

struct Report: Decodable {
    struct Seen: Decodable {
        let url: String
        let authorization: String?
        let cookie: String?
        let port: Int
    }
    struct Upload: Decodable {
        let type: String
        let size: Int
        let received: Int
        let body: String
    }
    let uploads: [Upload]
    let own: [Seen]
    let other: Int
}
let report = try JSONDecoder().decode(
    Report.self, from: Data(contentsOf: URL(string: base + "/report")!))
if let form = report.uploads.first {
    let lines = form.body.components(separatedBy: "\r\n")
    let boundary = form.type.components(separatedBy: "boundary=").last ?? "?"
    check("the form is whole", form.received == form.size && form.size > 3_000_000, form)
    check("the form starts right", lines[0] == "--" + boundary, form)
    check(
        "a name cannot add a line",
        lines[1].hasPrefix("Content-Disposition: form-data; name=\"file\"; filename=\"a%22X: y_")
            && lines[1].hasSuffix(".png\"") && lines[2] == "Content-Type: image/png"
            && lines[3].isEmpty && lines[4].hasPrefix("xxx"), lines)
}
if let form = report.uploads.last {
    let lines = form.body.components(separatedBy: "\r\n")
    check(
        "the other fields come before the file, and cannot add a line",
        lines[1] == "Content-Disposition: form-data; name=\"attached_type\""
            && lines[3] == "image/png--x"
            && lines[5] == "Content-Disposition: form-data; name=\"task\"" && lines[7] == "7"
            && lines[9].hasPrefix("Content-Disposition: form-data; name=\"attached_file\"; "),
        lines)
}
check("only what was meant arrived", report.uploads.count == 3, report.uploads.count)
check("the other server heard nothing", report.other == 0, report.other)
check("nothing was asked after a cancel", !report.own.contains { $0.url == "/never" }, report)
check("the session went along", report.own.allSatisfy { $0.authorization == "Bearer secret" }, report)
check("no cookie was sent", report.own.allSatisfy { $0.cookie == nil }, report)
let ports = report.own.filter { $0.url == "/file" }.map { $0.port }
check("downloads share a connection", Set(ports).count < ports.count, ports)
check("nothing came from a cache", report.own.filter { $0.url == "/file" }.count == 3, report)
check(
    "nor when a session of the system asked",
    report.own.filter { $0.url.hasPrefix("/words") }.count == 5, report)
let left = try FileManager.default.contentsOfDirectory(atPath: NSTemporaryDirectory())
    .filter { $0.hasPrefix("CFNetworkDownload") || $0.hasPrefix("URLSession") }
check("nothing is left in the system's folder", left.isEmpty, left)
try FileManager.default.removeItem(at: folder)
exit(failed == 0 ? 0 : 1)
