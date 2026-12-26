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
let place = files.temporaryDirectory.appendingPathComponent(UUID().uuidString)
let faces = place.appendingPathComponent("faces")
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
    withDestinationURL: place.appendingPathComponent("nowhere/at-all"))
check("deletes also when nothing can be noted", PushRemoval(folder: faces).remove() && !there())
try! files.removeItem(at: place)
exit(failed == 0 ? 0 : 1)
