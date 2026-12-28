public import Foundation
internal import NitroModules
internal import Security

/// The app's Keychain items. Public because Siri's actions run without any JavaScript.
// Keychain handling follows t3code's T3Platform module (MIT, Copyright (c) 2026 T3 Tools Inc.).
public enum SecureStore {
  private static func query(_ key: String) -> [String: Any] {
    [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "com.soopster.brumby.secure-store",
      kSecAttrAccount as String: key,
    ]
  }

  public static func read(_ key: String) throws -> String? {
    var query = Self.query(key)
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: AnyObject?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else {
      throw RuntimeError("Keychain read failed with status \(status)")
    }
    return String(decoding: data, as: UTF8.self)
  }

  static func write(_ key: String, _ value: String) throws {
    let data = Data(value.utf8)
    let update = [kSecValueData as String: data] as CFDictionary
    var status = SecItemUpdate(Self.query(key) as CFDictionary, update)
    if status == errSecItemNotFound {
      var insert = Self.query(key)
      insert[kSecValueData as String] = data
      insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      status = SecItemAdd(insert as CFDictionary, nil)
    }
    guard status == errSecSuccess else {
      throw RuntimeError("Keychain write failed with status \(status)")
    }
  }

  static func remove(_ key: String) throws {
    let status = SecItemDelete(Self.query(key) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      throw RuntimeError("Keychain delete failed with status \(status)")
    }
  }
}
