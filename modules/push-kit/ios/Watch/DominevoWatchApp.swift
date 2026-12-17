import SwiftUI

/// The watch app shell. It is a neutral placeholder until a debug phone hands it a probe config (planning#1242);
/// only then does the diagnostics probe, a test tool and not the product, appear.
@main
struct DominevoWatchApp: App {
  @StateObject private var link = ProbeLink.shared
  @Environment(\.scenePhase) private var scenePhase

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
    .onChange(of: scenePhase) { _, phase in
      guard phase == .active || phase == .background else { return }
      Task {
        await WatchPairingStatus.shared.load()
        if phase == .active { await WatchHub.shared.refreshIfDue() }
        await WatchHub.shared.report(foreground: phase == .active)
      }
    }
    WKNotificationScene(controller: LongLookController.self, category: LongLookCategories.dynamic)
    WKNotificationScene(controller: LongLookController.self, category: LongLookCategories.media)
    WKNotificationScene(controller: ProbeNotificationController.self, category: ProbeConstants.notificationCategory)
  }
}
