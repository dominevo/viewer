import Foundation
import Security

/// Whether the phone is locked right now. An extension cannot call `UIApplication.isProtectedDataAvailable`, so
/// the probe is a keychain item readable only while unlocked: the keychain refuses it with
/// `errSecInteractionNotAllowed` when the device is locked, and the decision is in `DeviceLock` (Core).
enum DeviceLockProbe {
  private static let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "push-kit.lock-probe",
    kSecAttrAccount as String: "probe",
  ]

  static func isLocked(log: PushKitLog) -> Bool { DeviceLock.isLocked(keychainStatus: status(log: log)) }

  /// The strict answer (`DeviceLock.isProvenUnlocked`). The keychain closes a few seconds after the phone is locked.
  static func isProvenUnlocked(log: PushKitLog) -> Bool { DeviceLock.isProvenUnlocked(keychainStatus: status(log: log)) }

  private static func status(log: PushKitLog) -> OSStatus {
    var read = query
    read[kSecReturnAttributes as String] = true
    var status = SecItemCopyMatching(read as CFDictionary, nil)
    if status == errSecItemNotFound {
      // First use: the item can only be created while unlocked, so the add is itself the probe.
      var add = query
      add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
      status = SecItemAdd(add as CFDictionary, nil)
    }
    if status != errSecSuccess, status != errSecItemNotFound, status != errSecDuplicateItem, status != -25308 {
      log.info("lock probe unexpected status", ["status": Int(status)])
    }
    return status
  }
}
