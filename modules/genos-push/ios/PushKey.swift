import Foundation
import Security

/// The key that opens this phone's notifications: 32 random bytes in the keychain, in the group the
/// app shares with its notification extension. It stays on this device, and is in no backup that
/// moves to another one.
enum PushKey {
    /// The shared group, from the Info.plist of the app and of the extension. Nil in a build
    /// without notifications.
    static var group: String? {
        Bundle.main.object(forInfoDictionaryKey: "GenosPushGroup") as? String
    }

    /// The folder of the shared group.
    static var folder: URL? {
        group.flatMap {
            FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0)
        }
    }

    private static func item(_ group: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "dev.genosai.push",
            kSecAttrAccount as String: "key",
            kSecAttrAccessGroup as String: group,
        ]
    }

    static func read() -> Data? {
        guard let group else { return nil }
        var query = item(group)
        query[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess else { return nil }
        return found as? Data
    }

    /// The key, made now when there is none.
    static func make() -> Data? {
        guard let group else { return nil }
        if let key = read() { return key }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            return nil
        }
        var added = item(group)
        added[kSecValueData as String] = Data(bytes)
        added[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(added as CFDictionary, nil)
        return status == errSecSuccess || status == errSecDuplicateItem ? read() : nil
    }

    /// False when the key may still be there.
    static func remove() -> Bool {
        guard let group else { return true }
        let status = SecItemDelete(item(group) as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
    }
}
