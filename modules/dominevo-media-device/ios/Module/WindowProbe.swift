import UIKit

/// The visible windows of the app's active scene, from the top down (planning#1777). Class names and numbers only, no
/// content and no text. It changes nothing: a window that should not be there is reported, never hidden or removed.
enum WindowProbe {
  /// How far above the bottom edge the second point is: where a tab bar or a playback bar sits.
  private static let bottomInset: CGFloat = 40

  /// Main queue only.
  static func describe() -> [[String: Any]] {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let scene = scenes.first(where: { $0.activationState == .foregroundActive }) ?? scenes.first else { return [] }
    let app: UIWindow? = UIApplication.shared.delegate?.window ?? nil
    let sceneApp: UIWindow? = (scene.delegate as? UIWindowSceneDelegate)?.window ?? nil
    let screen = scene.screen.bounds
    let windows = scene.windows
    return topDownOrder(levels: windows.map { Double($0.windowLevel.rawValue) })
      .map { windows[$0] }
      .filter { !$0.isHidden }
      .map { window in
        [
          "className": NSStringFromClass(type(of: window)),
          "level": Double(window.windowLevel.rawValue),
          "isHidden": window.isHidden,
          "alpha": Double(window.alpha),
          "isUserInteractionEnabled": window.isUserInteractionEnabled,
          "coversScreen": coversScreen(window: rect(window.frame), screen: rect(screen)),
          "isAppWindow": window === app || window === sceneApp,
          "hitCentre": hit(window, CGPoint(x: screen.midX, y: screen.midY)),
          "hitBottom": hit(window, CGPoint(x: screen.midX, y: screen.maxY - bottomInset)),
        ]
      }
  }

  private static func hit(_ window: UIWindow, _ onScreen: CGPoint) -> Any {
    let point = window.convert(onScreen, from: window.screen.coordinateSpace)
    guard let view = window.hitTest(point, with: nil) else { return NSNull() }
    return NSStringFromClass(type(of: view))
  }

  private static func rect(_ frame: CGRect) -> ProbedRect {
    ProbedRect(x: Double(frame.minX), y: Double(frame.minY), width: Double(frame.width), height: Double(frame.height))
  }
}
