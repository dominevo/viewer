import Foundation

/// The URL a design widget opens the app with: `<scheme>://device/<id>`, `camera/<id>`, `remote/<id>` or `home`, routed by the app
/// (`systemLinkRoute` in `src/apps/incoming-link.ts`). Opening runs nothing; a primary action a widget may run is an App Intent
/// (`RunPrimaryActionIntent`), and a lock or alarm opens the device through this URL.
public enum WidgetDeepLink {
  /// Info.plist key of the widget extension that names the app's URL scheme (the plugin writes it).
  public static let schemeKey = "WidgetTargetScheme"
  public static let fallbackScheme = "dominevo"

  /// The device page a `device.open` button opens: a device ref only (an action ref names no page).
  /// A command that asks first (`confirm`) carries its word as `?confirm=<word>`, so the page opens on the prompt. A word this
  /// build does not list is left out: the page opens plain and runs nothing.
  /// A command drawn from a tile that stands in for a container (`choiceFrom`, planning#1507) opens the container's page: the
  /// widget cell is the container's, whatever child its tile reads.
  public static func url(for command: WidgetCommand, scheme: String) -> URL? {
    guard case .device(let ref) = command.ref, var url = url(forDevice: command.choiceFrom ?? ref, scheme: scheme) else { return nil }
    guard let word = command.confirm, confirmWords.contains(word), var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
      return url
    }
    parts.queryItems = [URLQueryItem(name: "confirm", value: word)]
    url = parts.url ?? url
    return url
  }

  /// What a button with `command` does: a command that asks first (`confirm`) never runs from a widget, whatever its action says;
  /// it opens the device page on its prompt instead.
  public static func effectiveAction(_ action: WidgetAction, _ command: WidgetCommand?) -> WidgetAction {
    action == .deviceRun && command?.confirm != nil ? .deviceOpen : action
  }

  /// The hub's `TILE_CONFIRMS`.
  public static let confirmWords = Set(TileVocabulary.confirms)

  /// The remote a `device.remote` button opens (`remote/<id>`, the app's full-screen remote route).
  public static func url(forRemoteOf command: WidgetCommand, scheme: String) -> URL? {
    guard case .device(let id) = command.ref else { return nil }
    return url(host: "remote", id: id, scheme: scheme)
  }

  public static func url(forDevice id: Int, scheme: String) -> URL? { url(host: "device", id: id, scheme: scheme) }

  /// The page a row of a system widget opens: the device's, or the camera's live view.
  public static func url(for link: SystemLink, scheme: String) -> URL? {
    switch link {
    case .device(let id): return url(host: "device", id: id, scheme: scheme)
    case .camera(let id): return url(host: "camera", id: id, scheme: scheme)
    }
  }

  private static func url(host: String, id: Int, scheme: String) -> URL? {
    guard id > 0 else { return nil }
    var components = URLComponents()
    components.scheme = scheme.isEmpty ? fallbackScheme : scheme
    components.host = host
    components.path = "/\(id)"
    return components.url
  }

  /// The landing link of the shell (`src/apps/landing-target.ts`): `<scheme>://landing/<appId>?t=<kind>:<value>`. The app id is the
  /// one `apps.listApps` returns; the target is `<kind>:<value>` with a kind matching `[a-z][a-z0-9-]*`, which the app parses.
  /// Nil for an app id that is not a single path segment or a malformed target; no target opens the app itself.
  public static func url(forLanding appId: String, target: String? = nil, scheme: String) -> URL? {
    guard isLandingSegment(appId) else { return nil }
    var components = URLComponents()
    components.scheme = scheme.isEmpty ? fallbackScheme : scheme
    components.host = "landing"
    components.path = "/\(appId)"
    if let target {
      guard isLandingTarget(target) else { return nil }
      var allowed = CharacterSet.urlQueryAllowed
      allowed.remove(charactersIn: ":&=+#")
      components.percentEncodedQuery = "t=" + (target.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")
    }
    return components.url
  }

  /// The Calendar app's id in `apps.listApps`; it accepts `day:YYYY-MM-DD` and `event:<eventId>`.
  public static let calendarAppId = "calendar"

  /// `day:YYYY-MM-DD` of `date` on `calendar`'s clock, a Gregorian date like every one the app reads.
  public static func dayTarget(_ date: Date, calendar: Calendar) -> String {
    let parts = calendar.gregorian.dateComponents([.year, .month, .day], from: date)
    return String(format: "day:%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  /// `weather:<place id>`: the Calendar app's weather page, at a place.
  public static func weatherTarget(placeId: String) -> String { "weather:\(placeId)" }

  /// `event:<id>` of a HUB event: a phone event's id means nothing to the hub's calendar, so it has no target.
  public static func eventTarget(_ event: CalendarEventItem) -> String? {
    event.source == .hub && !event.id.isEmpty ? "event:\(event.id)" : nil
  }

  /// Whether a node of a widget of this size can be a link of its own. A small widget and the lock screen take one address
  /// only (the widget URL); a Link there is ignored, so none is drawn.
  public static func regionLinksAllowed(_ sizeClass: WidgetSizeClass) -> Bool {
    switch sizeClass {
    case .m, .l, .medium, .large: return true
    default: return false
    }
  }

  private static func isLandingSegment(_ value: String) -> Bool {
    !value.isEmpty && value.first != "." && !value.contains("..") && value.unicodeScalars.allSatisfy { $0.isASCII && (CharacterSet.alphanumerics.contains($0) || "-_.".unicodeScalars.contains($0)) }
  }

  private static func isLandingTarget(_ value: String) -> Bool {
    guard let colon = value.firstIndex(of: ":") else { return false }
    let kind = value[..<colon]
    guard let first = kind.unicodeScalars.first, ("a"..."z").contains(first) else { return false }
    return kind.unicodeScalars.allSatisfy { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" }
      && value.index(after: colon) != value.endIndex
  }

  /// The app itself, where a widget has one address and no page of its own to open.
  public static func home(scheme: String) -> URL? {
    var components = URLComponents()
    components.scheme = scheme.isEmpty ? fallbackScheme : scheme
    components.host = "home"
    return components.url
  }

  public static func url(for design: WidgetDesign, scheme: String) -> URL? {
    var components = URLComponents()
    components.scheme = scheme.isEmpty ? fallbackScheme : scheme
    let device = design.primaryDeviceId.flatMap { $0 > 0 ? $0 : nil }
    switch (design.tap, device) {
    case (.openDevice, let id?), (.primaryAction, let id?):
      components.host = "device"
      components.path = "/\(id)"
    case (.openCameraLive, let id?):
      components.host = "camera"
      components.path = "/\(id)"
    default:
      components.host = "home"
    }
    return components.url
  }
}
