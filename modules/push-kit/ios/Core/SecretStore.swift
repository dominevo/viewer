import Foundation
import Security

public enum SecretStoreError: Error, Equatable {
  case keychain(OSStatus)
}

/// Where the kit keeps its secrets. The keychain implementation is the real
/// one; tests use an in-memory twin so `swift test` never touches a login
/// keychain (no sharing group exists outside a signed app).
public protocol SecretStore {
  func read(service: String) throws -> Data?
  func write(_ data: Data, service: String) throws
  func remove(service: String) throws
}

/// Generic-password items in the shared keychain group. Readable after the
/// first unlock and never synced or backed up to another device, so a
/// notification arriving on a locked-since-boot phone is the only case that
/// cannot be served.
public struct KeychainSecretStore: SecretStore {
  /// `<team>.<group>`; nil leaves the item in the caller's default group.
  public let accessGroup: String?

  public init(accessGroup: String?) {
    self.accessGroup = accessGroup
  }

  public init(config: PushKitConfig) {
    self.init(accessGroup: config.keychainAccessGroup)
  }

  private static let account = "default"

  private func baseQuery(service: String) -> [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: KeychainSecretStore.account,
      kSecAttrSynchronizable as String: kCFBooleanFalse as Any,
    ]
    if let accessGroup = accessGroup { query[kSecAttrAccessGroup as String] = accessGroup }
    return query
  }

  public func read(service: String) throws -> Data? {
    var query = baseQuery(service: service)
    query[kSecReturnData as String] = kCFBooleanTrue
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess else { throw SecretStoreError.keychain(status) }
    return result as? Data
  }

  public func write(_ data: Data, service: String) throws {
    let update = SecItemUpdate(
      baseQuery(service: service) as CFDictionary,
      [kSecValueData as String: data] as CFDictionary)
    if update == errSecSuccess { return }
    guard update == errSecItemNotFound else { throw SecretStoreError.keychain(update) }
    var add = baseQuery(service: service)
    add[kSecValueData as String] = data
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    let status = SecItemAdd(add as CFDictionary, nil)
    guard status == errSecSuccess else { throw SecretStoreError.keychain(status) }
  }

  public func remove(service: String) throws {
    let status = SecItemDelete(baseQuery(service: service) as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { throw SecretStoreError.keychain(status) }
  }
}
