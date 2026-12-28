internal import Foundation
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

  /// New items go to the first group in Shared.entitlements, which the widgets read. One saved before there were widgets is
  /// in the app's own group, and an update leaves it there. The copy is made before the old one goes, so none is ever lost.
  public static func share(_ key: String) {
    var all = Self.query(key)
    all[kSecReturnAttributes as String] = true
    all[kSecMatchLimit as String] = kSecMatchLimitAll
    var result: AnyObject?
    guard SecItemCopyMatching(all as CFDictionary, &result) == errSecSuccess, let held = result as? [[String: Any]] else { return }
    let groups = held.compactMap { $0[kSecAttrAccessGroup as String] as? String }
    guard let old = groups.first(where: { !$0.hasSuffix(".shared") }) else { return }
    var own = Self.query(key)
    own[kSecAttrAccessGroup as String] = old
    if !groups.contains(where: { $0.hasSuffix(".shared") }) {
      var read = own
      read[kSecReturnData as String] = true
      var value: AnyObject?
      guard SecItemCopyMatching(read as CFDictionary, &value) == errSecSuccess, let data = value as? Data else { return }
      var insert = Self.query(key)
      insert[kSecValueData as String] = data
      insert[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      var made: AnyObject?
      insert[kSecReturnAttributes as String] = true
      guard SecItemAdd(insert as CFDictionary, &made) == errSecSuccess,
        let group = (made as? [String: Any])?[kSecAttrAccessGroup as String] as? String, group != old
      else { return }
    }
    SecItemDelete(own as CFDictionary)
  }

  static func remove(_ key: String) throws {
    let status = SecItemDelete(Self.query(key) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else {
      throw RuntimeError("Keychain delete failed with status \(status)")
    }
  }
}
