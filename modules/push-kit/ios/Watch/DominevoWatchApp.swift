import SwiftUI

/// The watch app shell. Today it is the diagnostics probe (planning#1242): a test tool the operator runs once on a
/// real watch, not the product.
@main
struct DominevoWatchApp: App {
  init() {
    ProbeLink.shared.activate()
  }

  var body: some Scene {
    WindowGroup {
      NavigationStack { DiagnosticsView() }
    }
    WKNotificationScene(controller: ProbeNotificationController.self, category: ProbeConstants.notificationCategory)
  }
}
