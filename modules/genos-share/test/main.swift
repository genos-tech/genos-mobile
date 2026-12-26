import Foundation

var failed = 0
func check(_ name: String, _ holds: Bool) {
    print("\(holds ? "ok  " : "FAIL") \(name)")
    if !holds { failed += 1 }
}

let files = FileManager.default
let root = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
let inbox = ShareInbox(folder: root.appendingPathComponent("shared"))
let app = root.appendingPathComponent("app")
var count = 0
func target() -> URL {
    count += 1
    return app.appendingPathComponent("share-\(count)")
}
func names() -> [String] { (try? files.contentsOfDirectory(atPath: inbox.folder.path)) ?? [] }
let now = Date().timeIntervalSince1970 * 1000

check("with nothing shared there is nothing", inbox.take(to: target(), now: now) == nil)

// Two at the same time: the one shared last comes first.
let later = inbox.begin()!
check("the app does not see one that is being filled", inbox.take(to: target(), now: now) == nil)
check("and leaves it alone", names().count == 1)
let (first, firstPath) = inbox.slot(in: later, number: 0, name: "Plan.pdf")!
let (second, secondPath) = inbox.slot(in: later, number: 1, name: "Plan.pdf")!
try! Data("one".utf8).write(to: first)
try! Data("two".utf8).write(to: second)
let twoFiles = SharedItem(
    files: [
        .init(path: firstPath, name: "Plan.pdf", mime: "application/pdf"),
        .init(path: secondPath, name: "Plan.pdf", mime: "application/pdf"),
    ], at: now - 20)
check("is finished", inbox.finish(later, with: twoFiles))
let page = SharedItem(text: "設計", link: "https://example.com", at: now - 10)
check("a page, too", inbox.finish(inbox.begin()!, with: page))
check("nothing is newer than itself", inbox.take(to: target(), after: now - 10, now: now) == nil)
check("the one shared last comes first", inbox.take(to: target(), now: now) == page)
check("the other stays", inbox.take(to: target(), after: now - 10, now: now) == nil)
let place = target()
let taken = inbox.take(to: place, now: now)
check("then the other", taken == twoFiles)
check(
    "with both files of one name",
    taken?.files.map { try? String(contentsOf: place.appendingPathComponent($0.path), encoding: .utf8) }
        == ["one", "two"])
check("each is given once", inbox.take(to: target(), now: now) == nil && names().isEmpty)

let old = SharedItem(text: "old", at: now - ShareInbox.longest - 1)
_ = inbox.finish(inbox.begin()!, with: old)
let unfinished = inbox.begin()!
try! files.setAttributes(
    [.modificationDate: Date(timeIntervalSinceNow: -ShareInbox.longest / 1000 - 60)],
    ofItemAtPath: unfinished.path)
try! files.createDirectory(
    at: inbox.folder.appendingPathComponent("no-list"), withIntermediateDirectories: true)
check("nothing old comes", inbox.take(to: target(), now: now) == nil)
check("and none of it stays", names().isEmpty)

_ = inbox.finish(inbox.begin()!, with: page)
check("forgets it all", inbox.clear() && inbox.take(to: target(), now: now) == nil)

check(
    "a longer address stays whole",
    ShareInbox.words(["Prices: https://a.example/ and https://a.example/pricing"], link: "https://a.example/")
        == "Prices:  and https://a.example/pricing")
check("a name leads nowhere else", ShareInbox.safe("../../a/b.txt") == "-..-a-b.txt")
check("a file always has a name", ShareInbox.safe("..") == "file" && ShareInbox.safe("") == "file")
let long = ShareInbox.safe(String(repeating: "設計", count: 100) + ".pdf")
check("a long name keeps its ending", long.hasSuffix(".pdf") && long.utf8.count <= 200)

let address = "https://example.com/a"
check(
    "an address stands there once",
    ShareInbox.words(["A page \(address)", "A page"], link: address) == "A page")
check("words without an address stay", ShareInbox.words([" a ", "b"], link: "") == "a\nb")

try? files.removeItem(at: root)
exit(failed == 0 ? 0 : 1)
