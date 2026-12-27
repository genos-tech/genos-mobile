import Foundation

// The sample of genos-api's `origin/tests/test_app_push.py` (`SealTests`): change both together.
let key = Data((0..<32).map { UInt8($0) })
let sample =
    "AAECAwQFBgcICQoLPCCicrGJpzm3Y9bk2MkRA6M+L5kY09deFEWW8H8dacZtdYzGjSm6NZwM98+kpUpXiiBCt3gw"
    + "O1TZAI/6mU0TZ2PfR9s2Qa6CnttJ73RsjmkJvy/79IDS4x5/Fy/5V1oMTxvYYkfAb/kfhd0zw5qd4JhLQN6RqQeg"
    + "b9AgovCNHX7aMWXp17+qJyeGJY4NuHmnB5fQVBgj9XroctwWz+XE1/ek+zjfmf0dlQHkm+fkt4u/4uhB6t8W2wqt"
    + "ueVL59Sbcjj52CH/oqxWO/HcmHS9tIJJnkdYLYKQRaO38yN/6td6ReKcyxJgFDZz3T3TJx1myrHEZ7yte3Dl/8G+"
    + "HWhGNS6JWw=="
// The same from a server that does not say the team.
let withoutTeam =
    "AAECAwQFBgcICQoLPCCicrGJpzm3Y9bk2MkRA6M+L5kY09deFEWW8H8dacZtdYzGjSm6NZwM98+kpUpXiiBCt3gw"
    + "O1TZAI/6mU0TZ2PfR9s2Qa6CnttJ73RsjmkJvy/79IDS4x5/Fy/5V1oMTxvYYkfAb/kfhd0zw5qd4JhLQN6RqQeg"
    + "b9AgovCNHX7aMWXp17+qJyeGJY4NuHmnB5fQVBgj9XroctwWz+XE1/ek+zjfmf0dlQHkm+fkt4u/4uhB6t8W2wqt"
    + "ueVL59Sbcjj52HDhxux1geawz5sfu4OEQGEt"

// The same with what the notification's picture is picked by (`PICTURE_SAMPLE` there).
let pictureSample =
    "AAECAwQFBgcICQoLPCCicrGJpzm3Y9bk2MkVCO2i7lueHjtcQQiQpzFLc8djZMeIw6QwolaGU8/q6ExBzGNCvG8w" +
    "OljcFqH6mmoWb1ffR/4wUKKCnfNJ73Zsj2PXNlZAWkEmGpHfpO5Xh9b/oIsph8ck53n2fUqdLxgOT9hSB5qA9kS3" +
    "f5lnqa/SDzuMfzmih7LmZW7QK5Nf4y36UsXTFxkz8Cv4Oo8YiKvL1LH6+3udlqMQ+AC1m6uiqpnqpqUAsYlE2FS5" +
    "8KRE95rLcn/o1zm74Kwab7DUi2zq5tQfzxMEZIqXQKW462Mp/4phGfbMikF2QTdllCrReA40y+ebT6xNOahroVBP" +
    "WZeOMCey6Le7dQ=="

// The same for one that can be answered in the notification (`REPLY_SAMPLE` there).
let replySample =
    "AAECAwQFBgcICQoLPCCicrGJpzm3Y9bk2MtUT/Cj5UCZDzMZGl3HpzFLYt1laYzGjfAnfu0mnGwDZKqxDdjHbttS"
    + "QFu7dKu++2JsDXG3KcZM8wpDaSbGTNWtIZ9X+KIRBgIwDdKe9q0M393g5Mg708Fwqyn/MQzUeBEMS9tSVYbaoRb/"
    + "YMkx/OHUDDfaamT3hPXncWuAPMRatT67FM7BVl1w5zmuc8oFn6KFl7Gt5TeAm+5EhQDsnOzhs96q4/pAuc9eiAbp"
    + "pepJpI7DPn3oyWnosP5Wb7DW32P1ppEfiwUfOpiUCNvxjisn5rcQae2V11ZbXAh3gmnXciMV7dWURK8Dq4k1CA8S"
    + "/754oySzx/WsuXtfWu0UN9MADmvvg+f05LjkgkdJXDI4loMqOWfveJjp7GP6Tl87brea8a6vYz959/1ytQV7IKYQ"
    + "cYvxplIT7wFNxMDXHhk74n9R9y+2s75p+DQmdt/1PXslt0KZoX2y0tY="

// The same for one whose answer is a comment on a task (`COMMENT_SAMPLE` there).
let commentSample =
    "AAECAwQFBgcICQoLPCCicrGJpzm3Y9bk2MtUT/Cj5UCZDzMZGl3HpzFLYt1laYzGjfAnfu0mnGwDZKqxDdjHbttS" +
    "QFu7dKu++2JsDXG3KcZM8wpDaSbGTNWtIZ9X+KIRBgIwDdKe9q0M38ng5Mg708Fwqyn/MQzUeBEMS9tSVYbaoRb/" +
    "YMkx/OHUDDfaamT3hPXncWuAPMRatT67FM7BQVRi+BXvMIUan7ydnbG7vHaGkqEbyRePn6/s/5mntehL74lJngbu" +
    "pvQQ8NLEPnzoyGnw4qoBM/7e23jpqdAcyxIIZo2QSPKqomNkrYoiUKeN3AJmXBgs8WLaeDEC4qqDROto8P8nUQYR" +
    "6MMGxFL8w6Ku+GQcA74BbJUXGD7olrewq5G4gb8HVj8sfqTOqrR4mQ=="

var failed = 0
func check(_ name: String, _ holds: Bool) {
    print("\(holds ? "ok  " : "FAIL") \(name)")
    if !holds { failed += 1 }
}

func part(_ sealed: String, version: Int = 1) -> [String: Any] {
    ["v": version, "sealed": sealed]
}

func words(team: String?) -> PushWords {
    PushWords(
        title: "Aoi in 設計", subtitle: "設計", body: "明日の打ち合わせ、15時からでいいですか？",
        url: "/workspace/chat/gm/0b5e1c3a-2f0d-4a57-9d3e-6f1c2b9a8d10", category: "chats", team: team)
}

check(
    "opens what the server sealed",
    PushSeal.open(part(sample), key: key) == words(team: "5d0c7f1e-8a42-4b7e-9f63-2c1d4e5f6a7b"))
check("opens one without a team", PushSeal.open(part(withoutTeam), key: key) == words(team: nil))
let untold = PushSeal.open(part(sample), key: key)
check("a server from before says nothing of a picture",
    untold?.who == nil && untold?.app == nil && untold?.direct == nil)
let pictured = PushSeal.open(part(pictureSample), key: key)
check(
    "opens who it is about",
    pictured?.title == "Aoi mentioned you"
        && pictured?.who == "7d1f0c52-8a3b-4f6e-9c21-3b5a7e9d0f14" && pictured?.app == "claude"
        && pictured?.direct == 1)
check("a server from before says nothing of an answer", untold != nil && untold?.reply == nil)
let answerable = PushSeal.open(part(replySample), key: key)
let place = PushReply(
    id: "c1f3a5e7-0b2d-4c6e-8a90-1b3d5f7a9c0e", pass: "eyJkIjoiMSJ9:1vXyZ0:abc_DEF-123",
    chat: "0b5e1c3a-2f0d-4a57-9d3e-6f1c2b9a8d10", thread: "6e8a0c2e-4f61-4b83-9da5-c7e9f1b3d5a7")
check("opens what an answer needs", answerable?.reply == place)
check("a message is answered as a message", place.category == PushReply.messageCategory)
let commented = PushSeal.open(part(commentSample), key: key)
let onTask = PushReply(
    id: "c1f3a5e7-0b2d-4c6e-8a90-1b3d5f7a9c0e", pass: "eyJkIjoiMSJ9:1vXyZ0:abc_DEF-123", chat: nil,
    task: "42")
check("opens what an answer about a task needs", commented?.commentReply == onTask)
check("that is not under the name an app from before reads", commented?.reply == nil)
check("a comment is answered as a comment", onTask.category == PushReply.commentCategory)
check("not with another key", PushSeal.open(part(sample), key: Data(repeating: 7, count: 32)) == nil)
check("not with a short key", PushSeal.open(part(sample), key: Data(repeating: 7, count: 16)) == nil)
var changed = Data(base64Encoded: sample)!
changed[20] ^= 1
check("not when changed", PushSeal.open(part(changed.base64EncodedString()), key: key) == nil)
check("not another version", PushSeal.open(part(sample, version: 2), key: key) == nil)
check("not what is no seal", PushSeal.open(part("AAAA"), key: key) == nil)
check("not without the part", PushSeal.open(nil, key: key) == nil)

// The faces that will not be deleted are remembered, also over a start of the app.
let files = FileManager.default
let folder = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
let faces = folder.appendingPathComponent("faces")
func fill() {
    try! files.createDirectory(at: faces, withIntermediateDirectories: true)
    try! Data("x".utf8).write(to: faces.appendingPathComponent("a.png"))
}
func there() -> Bool { files.fileExists(atPath: faces.path) }
fill()
check("deletes the faces", PushRemoval(folder: faces).remove() && !there())
check("with none there, there is nothing to do", PushRemoval(folder: faces).remove())
fill()
var stuck = PushRemoval(folder: faces)
stuck.delete = { _ in throw CocoaError(.fileWriteNoPermission) }
check("says when they would not go", !stuck.remove() && there())
check("and tries again later", PushRemoval(folder: faces).finish() && !there())
fill()
check("then owes nothing more", PushRemoval(folder: faces).finish() && there())
// A note that cannot be written: its name points to where nothing can be.
try! files.createSymbolicLink(
    at: faces.appendingPathExtension("remove"),
    withDestinationURL: folder.appendingPathComponent("nowhere/at-all"))
check("deletes also when nothing can be noted", PushRemoval(folder: faces).remove() && !there())
try! files.removeItem(at: folder)

// An answer stays on the phone until the server has it.
let waiting = PushReplies(
    folder: files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        .appendingPathComponent("replies"))
let answer = PushAnswer(
    reply: place, team: "5d0c7f1e-8a42-4b7e-9f63-2c1d4e5f6a7b",
    url: "/workspace/chat/dm/0b5e1c3a-2f0d-4a57-9d3e-6f1c2b9a8d10", text: "はい、15時で。",
    at: 1_798_300_000_000)
check("with no answer there is none", waiting.all().isEmpty)
check("keeps an answer", waiting.keep(answer) && waiting.all() == [answer])
let earlier = PushAnswer(
    reply: PushReply(
        id: "d1f3a5e7-0b2d-4c6e-8a90-1b3d5f7a9c0e", pass: "x", chat: place.chat, thread: nil),
    team: nil, url: "", text: "Before", at: 1_798_200_000_000)
check("the earliest first", waiting.keep(earlier) && waiting.all() == [earlier, answer])
check("not under a name that leads elsewhere", !waiting.keep(
    PushAnswer(
        reply: PushReply(id: "../../out", pass: "x", chat: place.chat, thread: nil), team: nil,
        url: "", text: "x", at: 1)))
try! Data("no answer".utf8).write(
    to: waiting.folder.appendingPathComponent("\(UUID().uuidString.lowercased()).json"))
check("passes over what it cannot read", waiting.all() == [earlier, answer])
check("lets go of one", waiting.remove(earlier.reply.id) && waiting.all() == [answer])
check("that is gone, too, when it was never there", waiting.remove(earlier.reply.id))
check("knows whether one waits", waiting.has(place.id) && !waiting.has(earlier.reply.id))
check("forgets them all", waiting.clear() && waiting.all().isEmpty)

let request = PushAnswer.request(to: "https://api.example.com", for: answer)
let sent = request?.httpBody.flatMap {
    try? JSONSerialization.jsonObject(with: $0) as? [String: String]
}
check(
    "sends the pass and the text, and nothing else",
    request?.url?.absoluteString == "https://api.example.com/api/v2/app/push/reply/"
        && request?.httpMethod == "POST" && sent == ["pass": place.pass, "text": answer.text])
check("sends nowhere without a server", PushAnswer.request(to: "", for: answer) == nil)

// A call for the call screen: the sample of genos-api's `test_app_push_ring.py`.
let ringSample =
    "AAECAwQFBgcICQoLPCC4eqiA4CGvAPjikb0ZA+K95hbcWTwUWRPHvz+BqB/puCbeg+N67RDAE4iqvQoIjGwFvDnl" +
    "wvcN8Rp9NdeU28cR/x7gtAtXemXJXI22b9Bcu/lAWkEwAJyT8KkU0oOv/pxphZMn+X+zJF+GelgVHY0CT5KF8xa3" +
    "f5xmqbaDW2iNMzeklvvpJnqNapsf9TutRJ+QRVRy9mXvN4kD1bWEwabzrnbemf0bilu8zu2tstmqq+cb7Z1AkVe8" +
    "8aNFoIKVJS29mC/x9LlWJaDEgGO4qZEfiwUHZtWDS+XyrjJl7JsvT/bS3SfaPW8HlGXDo94aJVwKjw=="
let ring = RingWords.open(["v": 1, "sealed": ringSample], key: key)
check(
    "opens a call",
    ring
        == RingWords(
            name: "Aoi Tanaka", chat: "設計", huddle: "0b5e1c3a-2f0d-4a57-9d3e-6f1c2b9a8d10",
            channel: "5d0c7f1e-8a42-4b7e-9f63-2c1d4e5f6a7b",
            url: "/workspace/chat/gm/5d0c7f1e-8a42-4b7e-9f63-2c1d4e5f6a7b",
            pass: "a-pass:for:this-call"))
check("says who calls and into what", ring?.title == "Aoi Tanaka · 設計")
check("a call is no notification", PushSeal.open(["v": 1, "sealed": ringSample], key: key) == nil)
check("a notification is no call", RingWords.open(["v": 1, "sealed": sample], key: key) == nil)
let asked = ring?.request(to: "https://api.example.com")
func said(_ body: Data?) -> NSDictionary? {
    body.flatMap {
        try? JSONSerialization.jsonObject(with: $0) as? NSDictionary
    }
}
check(
    "asks for this one call",
    asked?.url?.absoluteString == "https://api.example.com/api/v2/app/push/ring/"
        && asked?.httpMethod == "POST" && said(asked?.httpBody) == ["pass": "a-pass:for:this-call"])
check(
    "and declines it",
    said(ring?.request(to: "https://api.example.com", decline: true)?.httpBody)
        == ["pass": "a-pass:for:this-call", "decline": true])
check("asks nobody without a server", ring?.request(to: "") == nil)
func heard(_ text: String) -> RingState? { RingState.read(Data(text.utf8)) }
check("hears that it is over", heard("{\"state\":\"over\"}") == .over)
check("hears that it was answered elsewhere", heard("{\"state\":\"answered\"}") == .answered)
check("rings on when the answer is another one", heard("{\"detail\":\"later\"}") == nil)
check("rings on without an answer", heard("<html>") == nil)

func sound(_ chosen: String?, sounds: Bool = true, category: String = "message") -> String? {
    PushSound.file(chosen: chosen, standard: "genos-rise", sounds: sounds, category: category)
}
check("plays the default when nothing was chosen", sound(nil) == "genos-rise.wav")
check("plays the chosen one", sound("genos-wood") == "genos-wood.wav")
check("leaves iOS's own when that was chosen", sound(PushSound.system) == nil)
check("leaves a silent one silent", sound("genos-wood", sounds: false) == nil)
check("leaves a call as it rings", sound("genos-wood", category: "huddle_ring") == nil)

let shared = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
try! FileManager.default.createDirectory(at: shared, withIntermediateDirectories: true)
check("has no choice before one is made", PushSound.chosen(in: shared) == nil)
check("keeps the choice", PushSound.choose("genos-glass", in: shared))
check("and reads it back", PushSound.chosen(in: shared) == "genos-glass")
check("keeps nothing without a shared folder", !PushSound.choose("genos-glass", in: nil))
exit(failed == 0 ? 0 : 1)
