import Foundation
import Security

/// Reads what the app saved in the Keychain group both share. Only reads: the app's own is in Modules/AppPlatform, which
/// brings JavaScript with it and is too large for a widget.
enum SecureStore {
  struct Failure: Error { let status: OSStatus }

  static func read(_ key: String) throws -> String? {
    var result: AnyObject?
    let status = SecItemCopyMatching([
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "com.soopster.brumby.secure-store",
      kSecAttrAccount as String: key,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ] as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    // Also while the phone is locked, when the credential cannot be read.
    guard status == errSecSuccess, let data = result as? Data else { throw Failure(status: status) }
    return String(decoding: data, as: UTF8.self)
  }
}
