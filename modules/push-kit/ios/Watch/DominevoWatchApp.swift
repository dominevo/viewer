import SwiftUI

/// The watch app shell. It is a neutral placeholder until a debug phone hands it a probe config (planning#1242);
/// only then does the diagnostics probe, a test tool and not the product, appear.
@main
struct DominevoWatchApp: App {
  @StateObject private var link = ProbeLink.shared

  init() {
    ProbeLink.shared.activate()
  }

  var body: some Scene {
    WindowGroup {
      if link.configLoaded {
        NavigationStack { DiagnosticsView() }
      } else {
        PlaceholderView()
      }
    }
    WKNotificationScene(controller: ProbeNotificationController.self, category: ProbeConstants.notificationCategory)
  }
}
