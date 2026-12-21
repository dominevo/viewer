import Foundation

/// Whether the expanded notification holds a placeholder for the controls row before the hub answers. Only when
/// controls are plausibly coming: a grant alone is not enough (a push with no device, or a device the cache already
/// knows has none, would show an empty grey row that later collapses).
public enum ControlsReservation {
  public enum Decision: Equatable {
    case reserve
    case skip(reason: String)
  }

  /// `cachedEntryCount` is what the controls cache holds for this device and version: nil = unknown, 0 = known empty.
  public static func decide(hasGrant: Bool, deviceID: Int?, cachedEntryCount: Int?) -> Decision {
    guard hasGrant else { return .skip(reason: "no-grant") }
    guard let deviceID, deviceID > 0 else { return .skip(reason: "no-device") }
    if let cachedEntryCount, cachedEntryCount == 0 { return .skip(reason: "cached-empty") }
    return .reserve
  }
}
