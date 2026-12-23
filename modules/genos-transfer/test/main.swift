// Tries `Transfer` on Linux, where Swift has the same Foundation. Run by `scripts/test-transfer.sh`.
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
    _ path: String, _ name: String = "a.png", size: Int = 3_000_000, cancelAfter: Double? = nil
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
    transfer.upload(request(path), from: source, name: name, mime: "image/png", form: form)
    if let cancelAfter {
        Thread.sleep(forTimeInterval: cancelAfter)
        transfer.cancel()
    }
    if done.wait(timeout: .now() + 15) == .timedOut { check("\(path) ends", false) }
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
    let (answer, _, left) = upload("/early", size: 80_000_000)
    check("a refusal half way is a refusal", answer.status == 404 && answer.problem == nil && !left, answer)
}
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

struct Report: Decodable {
    struct Seen: Decodable {
        let url: String
        let authorization: String?
        let cookie: String?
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
check("only what was meant arrived", report.uploads.count == 2, report.uploads.count)
check("the other server heard nothing", report.other == 0, report.other)
check("nothing was asked after a cancel", !report.own.contains { $0.url == "/never" }, report)
check("the session went along", report.own.allSatisfy { $0.authorization == "Bearer secret" }, report)
check("no cookie was sent", report.own.allSatisfy { $0.cookie == nil }, report)
check("nothing came from a cache", report.own.filter { $0.url == "/file" }.count == 3, report)
let left = try FileManager.default.contentsOfDirectory(atPath: NSTemporaryDirectory())
    .filter { $0.hasPrefix("CFNetworkDownload") || $0.hasPrefix("URLSession") }
check("nothing is left in the system's folder", left.isEmpty, left)
try FileManager.default.removeItem(at: folder)
exit(failed == 0 ? 0 : 1)
