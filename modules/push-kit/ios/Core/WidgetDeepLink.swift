import Foundation

/// The URL a design widget opens the app with: `<scheme>://device/<id>`, `camera/<id>` or `home`, routed by the app
/// (`systemLinkRoute` in `src/apps/incoming-link.ts`). Opening runs nothing; a primary action a widget may run is an App Intent
/// (`RunPrimaryActionIntent`), and a lock or alarm opens the device through this URL.
public enum WidgetDeepLink {
  /// Info.plist key of the widget extension that names the app's URL scheme (the plugin writes it).
  public static let schemeKey = "WidgetTargetScheme"
  public static let fallbackScheme = "dominevo"

  public static func url(for design: WidgetDesign, scheme: String) -> URL? {
    var components = URLComponents()
    components.scheme = scheme.isEmpty ? fallbackScheme : scheme
    let device = design.primary.map(\.deviceId).flatMap { $0 > 0 ? $0 : nil }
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
