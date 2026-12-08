import Foundation

/// Keys the service extension writes into `userInfo` for whoever handles the
/// notification later: the content extension and the app-side delegate.
public enum PushKitUserInfo {
  /// `[[String: Any]]`, one entry per button (see `ButtonRecord`).
  public static let buttons = "pushKitButtons"
  /// The URL a plain tap on the notification opens, when the payload named one.
  public static let tapURL = "pushKitTapURL"
}
