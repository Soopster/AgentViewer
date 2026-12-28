internal import NitroModules

final class HybridAppPlatform: HybridAppPlatformSpec {
  func getSecureItem(key: String) throws -> String? { try SecureStore.read(key) }
  func setSecureItem(key: String, value: String) throws { try SecureStore.write(key, value) }
  func removeSecureItem(key: String) throws { try SecureStore.remove(key) }

  func setOpenURLListener(listener: any Callback<(String), Void>) throws {
    AppLinks.shared.setListener(listener)
  }
}
