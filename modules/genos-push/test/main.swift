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
check("not with another key", PushSeal.open(part(sample), key: Data(repeating: 7, count: 32)) == nil)
check("not with a short key", PushSeal.open(part(sample), key: Data(repeating: 7, count: 16)) == nil)
var changed = Data(base64Encoded: sample)!
changed[20] ^= 1
check("not when changed", PushSeal.open(part(changed.base64EncodedString()), key: key) == nil)
check("not another version", PushSeal.open(part(sample, version: 2), key: key) == nil)
check("not what is no seal", PushSeal.open(part("AAAA"), key: key) == nil)
check("not without the part", PushSeal.open(nil, key: key) == nil)
exit(failed == 0 ? 0 : 1)
