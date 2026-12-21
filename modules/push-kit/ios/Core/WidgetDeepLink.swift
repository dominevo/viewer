import Foundation

/// The URL a design widget opens the app with: `<scheme>://device/<id>`, `camera/<id>`, `remote/<id>` or `home`, routed by the app
/// (`systemLinkRoute` in `src/apps/incoming-link.ts`). Opening runs nothing; a primary action a widget may run is an App Intent
/// (`RunPrimaryActionIntent`), and a lock or alarm opens the device through this URL.
public enum WidgetDeepLink {
  /// Info.plist key of the widget extension that names the app's URL scheme (the plugin writes it).
  public static let schemeKey = "WidgetTargetScheme"
  public static let fallbackScheme = "dominevo"

  /// The device page a `device.open` button opens: a device ref only (an action ref names no page).
  public static func url(for command: WidgetCommand, scheme: String) -> URL? {
    guard case .device(let id) = command.ref else { return nil }
    return url(forDevice: id, scheme: scheme)
  }

  /// The remote a `device.remote` button opens (`remote/<id>`, the app's full-screen remote route).
  public static func url(forRemoteOf command: WidgetCommand, scheme: String) -> URL? {
    guard case .device(let id) = command.ref else { return nil }
    return url(host: "remote", id: id, scheme: scheme)
  }

  public static func url(forDevice id: Int, scheme: String) -> URL? { url(host: "device", id: id, scheme: scheme) }

  private static func url(host: String, id: Int, scheme: String) -> URL? {
    guard id > 0 else { return nil }
    var components = URLComponents()
    components.scheme = scheme.isEmpty ? fallbackScheme : scheme
    components.host = host
    components.path = "/\(id)"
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
