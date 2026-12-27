import Foundation

extension WatchPairingRecord {
  /// The section of `SystemCache` this pairing's answers are kept in. It names the hub AND the pairing: a watch paired again,
  /// perhaps for another person, never shows what the one before it read.
  public var systemSlot: String { "\(hubId):\(deviceId)" }
}
