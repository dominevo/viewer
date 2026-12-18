import Foundation

/// The URL a design widget opens the app with. Opening runs nothing.
// TODO(planning#1353): the app must route these (`device/<id>`, `camera/<id>`); `primaryAction` becomes an App Intent.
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
