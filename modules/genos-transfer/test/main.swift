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
    let own: [Seen]
    let other: Int
}
let report = try JSONDecoder().decode(
    Report.self, from: Data(contentsOf: URL(string: base + "/report")!))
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
