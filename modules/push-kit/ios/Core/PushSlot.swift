import CryptoKit
import Foundation

/// Which key pair and registration an item belongs to. The device holds one
/// slot per server it registered with, and the `legacy` slot: the unsuffixed
/// items an earlier build wrote for the single shared key. Legacy is never
/// deleted by a migration; the app keeps using it for the server that
/// confirmed it.
public struct PushSlot: Equatable, Hashable {
  /// `legacy`, or 16 hex characters of the SHA-256 of the app's server key.
  public let id: String

  public static let legacy = PushSlot(id: "legacy")

  public init(id: String) { self.id = id }

  /// A stable, keychain-safe name for a server key, whatever characters it has.
  public static func hub(key: String) -> PushSlot {
    let digest = SHA256.hash(data: Data(key.utf8))
    return PushSlot(id: digest.prefix(8).map { String(format: "%02x", $0) }.joined())
  }

  public var isLegacy: Bool { self == PushSlot.legacy }

  /// The keychain service of one item of this slot: the legacy slot keeps the original name.
  public func scoped(_ service: String) -> String { isLegacy ? service : "\(service).\(id)" }
}
