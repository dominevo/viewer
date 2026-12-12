import Foundation

/// Keys the service extension writes into `userInfo` for whoever handles the
/// notification later: the content extension and the app-side delegate.
public enum PushKitUserInfo {
  /// `[[String: Any]]`, one entry per button (see `ButtonRecord`).
  public static let buttons = "pushKitButtons"
  /// The URL a plain tap on the notification opens, when the payload named one.
  public static let tapURL = "pushKitTapURL"
  /// The https page of a LIVE attachment. The payload is sealed, so only the
  /// service extension can read it; the content extension gets it from here.
  public static let liveURL = "pushKitLiveURL"
  /// The one-shot exchange URL of a LIVE_GRANT attachment (a credential).
  public static let liveGrantURL = "pushKitLiveGrantURL"
  /// `[[String: String]]`, the ordered media of the push: `{"kind": "IMAGE|GIF|VIDEO", "url": "<http(s) url>"}` (see
  /// `MediaHandOver`). The first still is also the notification attachment.
  public static let media = "pushKitMedia"
  /// The key slot that opened the push: its endpoint and token serve the buttons.
  public static let slot = "pushKitSlot"
}
