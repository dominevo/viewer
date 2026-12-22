import Foundation

/// The round "open in app" button at the trailing edge of the expanded notification's header. Its icon is the catalog
/// key of the sealed `open` object (`{app, target, icon?}` or `{url, icon?}`, beside `tap`). The destination is NOT
/// read here: a tap is the notification's default action. The wire names live in this one type.
public enum OpenAppButton {
  /// The icon key of a sealed `open` value; nil when `open` is absent, malformed (not an object, or neither variant
  /// complete) or names no icon.
  public static func icon(inPayload raw: Any?) -> String? {
    guard let object = raw as? [String: Any] else { return nil }
    func text(_ name: String) -> String? { (object[name] as? String).flatMap { $0.isEmpty ? nil : $0 } }
    guard (text("app") != nil && text("target") != nil) || text("url") != nil else { return nil }
    return text("icon")
  }

  /// The catalog icon to draw: the one the service extension handed over when the catalog has it, else the neutral
  /// open-app icon.
  public static func icon(fromUserInfo userInfo: [AnyHashable: Any], exists: (String) -> Bool) -> String {
    if let key = userInfo[PushKitUserInfo.openIcon] as? String, exists(key) { return key }
    return ControlIcon.openAppKey
  }
}

/// The one line the controls grid shows under (or instead of) its cells, and whether the row is there at all.
public enum ControlsMessage {
  /// A refusal flashes over the steady line for a few seconds; the steady line (`controlsUnavailable`, shown while the
  /// grid is degraded) is back when the flash goes.
  public static func text(flash: String?, degraded: Bool, preferredLanguages: [String] = Locale.preferredLanguages)
    -> String?
  {
    flash ?? (degraded ? ControlChips.text(.controlsUnavailable, preferredLanguages: preferredLanguages) : nil)
  }

  /// The row is hidden only when there is neither a cell nor a line to show.
  public static func rowHidden(chipCount: Int, message: String?) -> Bool { chipCount == 0 && message == nil }
}
