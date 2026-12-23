import Foundation

/// Where the sealed `open` object sends a tap: an app of the shell at a target, or a URL.
public enum OpenDestination: Equatable {
  case landing(app: String, target: String)
  case url(String)
}

/// The sealed `open` object (`{app, target, icon?}` or `{url, icon?}`, beside `tap`). It is the notification's default
/// action: a plain tap and the round "open in app" button at the trailing edge of the expanded header both follow it.
/// The wire names live in this one type.
public enum OpenAppButton {
  private static func text(_ object: [String: Any], _ name: String) -> String? {
    (object[name] as? String).flatMap { $0.isEmpty ? nil : $0 }
  }

  /// The destination of a sealed `open` value; nil when `open` is absent or malformed (not an object, or neither variant
  /// complete). The app form wins when both are present.
  public static func destination(inPayload raw: Any?) -> OpenDestination? {
    guard let object = raw as? [String: Any] else { return nil }
    if let app = text(object, "app"), let target = text(object, "target") { return .landing(app: app, target: target) }
    return text(object, "url").map { .url($0) }
  }

  /// The icon key of a sealed `open` value; nil when `open` is absent, malformed or names no icon.
  public static func icon(inPayload raw: Any?) -> String? {
    guard destination(inPayload: raw) != nil, let object = raw as? [String: Any] else { return nil }
    return text(object, "icon")
  }

  /// The link a tap opens, in the form a `tap` URL has: a landing link of the shell (`WidgetDeepLink.url(forLanding:)`),
  /// carrying `hub` so a hub the app has saved but is not on still offers the switch, or the URL as it is. Nil when a
  /// landing cannot be built (an app id or target the shell would not read).
  public static func link(for destination: OpenDestination, hub: String?, scheme: String) -> String? {
    switch destination {
    case .url(let url): return url
    case .landing(let app, let target):
      guard let url = WidgetDeepLink.url(forLanding: app, target: target, scheme: scheme),
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
      else { return nil }
      if let hub, !hub.isEmpty {
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: ":/?&=+#")
        parts.percentEncodedQuery = (parts.percentEncodedQuery ?? "") + "&hub="
          + (hub.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")
      }
      return parts.url?.absoluteString
    }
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
