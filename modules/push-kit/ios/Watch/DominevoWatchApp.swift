import SwiftUI

/// The watch app shell: the home pages (planning#1242 S2); the diagnostics probe, a test tool, sits behind the gear.
@main
struct DominevoWatchApp: App {
  @Environment(\.scenePhase) private var scenePhase

  init() {
    ProbeLink.shared.activate()
    // The walkie's call-push registry: a push that opens the app arrives before any view exists.
    Task { @MainActor in WalkieWatch.shared.start() }
  }

  var body: some Scene {
    WindowGroup {
      WatchHomeView()
    }
    .onChange(of: scenePhase) { _, phase in
      guard phase == .active || phase == .background else { return }
      Task {
        await WatchPairingStatus.shared.load()
        if phase == .active {
          await WatchHub.shared.refreshIfDue()
          // The walkie complications' edit sheet lists what the hub last said, so it is read whenever the app opens.
          _ = await WalkieWatch.shared.loadTargets()
        }
        await WatchHub.shared.report(foreground: phase == .active)
      }
    }
    WKNotificationScene(controller: LongLookController.self, category: LongLookCategories.dynamic)
    WKNotificationScene(controller: LongLookController.self, category: LongLookCategories.media)
    WKNotificationScene(controller: ProbeNotificationController.self, category: ProbeConstants.notificationCategory)
  }
}
