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
  /// landing cannot be built (an app id or target the shell would not read) or the URL is one the app would not route
  /// (`isRoutable`): the caller then falls back to `tap`.
  public static func link(for destination: OpenDestination, hub: String?, scheme: String) -> String? {
    switch destination {
    case .url(let url): return isRoutable(url, scheme: scheme) ? url : nil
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

  /// The app's own URL schemes, production and the development variant (`OWN_SCHEMES` of
  /// `src/notifications/response-routing.ts`, which a spec there holds to this list).
  public static let ownSchemes: Set<String> = ["dominevo", "dominevo.dev"]

  /// Whether a URL has a scheme the app handles on a tap (the scheme half of `classifyNotificationUrl`): it must read as
  /// `<scheme>://...` with a web scheme (opened outside) or one of the app's own (routed inside). A bare path such as
  /// `/camera/7`, or any other scheme, is ignored there, so it must not win over a `tap` that works. The route itself is
  /// not checked: the app still ignores an own-scheme URL whose path it does not know.
  public static func isRoutable(_ url: String, scheme: String) -> Bool {
    let text = url.trimmingCharacters(in: .whitespacesAndNewlines)
    guard let end = text.range(of: "://"), end.lowerBound > text.startIndex else { return false }
    let name = text[..<end.lowerBound].lowercased()
    guard let first = name.unicodeScalars.first, CharacterSet.lowercaseLetters.contains(first), first.isASCII,
      name.unicodeScalars.allSatisfy({ $0.isASCII && (CharacterSet.alphanumerics.contains($0) || "+.-".unicodeScalars.contains($0)) })
    else { return false }
    return name == "https" || name == "http" || ownSchemes.contains(name) || (!scheme.isEmpty && name == scheme.lowercased())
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

/// Whether the controls row is on screen. The review panel takes its place (`setSuppressed`), and what the row was
/// showing is kept meanwhile, so it comes back as it was when the general panel is back: its cells, or its one line alone.
public struct ControlsRowVisibility: Equatable {
  private var chipCount = 0
  private var message: String?
  public private(set) var isSuppressed = false

  public init() {}

  public var isHidden: Bool { isSuppressed || ControlsMessage.rowHidden(chipCount: chipCount, message: message) }

  /// What the row holds now, drawn or not.
  public mutating func holds(chipCount: Int, message: String?) {
    self.chipCount = chipCount
    self.message = message
  }

  /// False when nothing changed.
  @discardableResult
  public mutating func setSuppressed(_ value: Bool) -> Bool {
    guard value != isSuppressed else { return false }
    isSuppressed = value
    return true
  }
}
