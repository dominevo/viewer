import SwiftUI
import WidgetKit

/// Receives the widget push token (iOS 26, planning#1443) and leaves it for the app: this runs in the extension, which has no App
/// Attest session to reach the relay, so the app sends it at its next foreground. No device or widget name is logged.
@available(iOS 26.0, *)
struct DominevoWidgetPushHandler: WidgetPushHandler {
  private static let log = PushKitLog(subsystem: Bundle.main.bundleIdentifier ?? "push-kit", category: "widget", source: "nce")

  func pushTokenDidChange(_ pushInfo: WidgetPushInfo, widgets: [WidgetInfo]) {
    let held = WidgetPushToken.held(token: pushInfo.token, widgetCount: widgets.count)
    guard let store = WidgetPushTokenStore.appGroup() else {
      Self.log.warning("widget push token not kept", ["reason": "no app group"])
      return
    }
    let saved = store.save(held)
    Self.log.info("widget push token changed", ["widgets": widgets.count, "held": held != nil, "saved": saved])
    Self.log.flush()
  }
}

extension WidgetConfiguration {
  /// A widget the hub can reload by a push takes the handler; an older system keeps the 15 minute timeline alone.
  /// The two branches return different types: an opaque result may differ across an availability check (SE-0360).
  func reloadedByPush() -> some WidgetConfiguration {
    if #available(iOS 26.0, *) {
      return pushHandler(DominevoWidgetPushHandler.self)
    } else {
      return self
    }
  }
}
