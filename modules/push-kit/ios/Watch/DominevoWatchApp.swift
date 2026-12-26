import SwiftUI

/// The watch app shell: the home pages (planning#1242 S2); the diagnostics probe, a test tool, sits behind the gear.
@main
struct DominevoWatchApp: App {
  @Environment(\.scenePhase) private var scenePhase
  @ObservedObject private var pairing = WatchPairingStatus.shared

  init() {
    ProbeLink.shared.activate()
    // The default action of a notification (the long look's open buttons) arrives here, on a cold start too.
    WatchNotificationResponder.shared.install()
    // The walkie's call-push registry: a push that opens the app arrives before any view exists.
    Task { @MainActor in WalkieWatch.shared.start() }
  }

  var body: some Scene {
    WindowGroup {
      // The hub the app shows is part of the root's identity: switching it rebuilds every model, so nothing read from
      // one hub is drawn or commanded on another.
      WatchHomeView(hub: pairing.shown).id(pairing.shown)
        // Outside that identity: the tap of a widget can start the app, before the hub is known, and the home is then rebuilt.
        .onOpenURL { WatchNotificationInbox.shared.open($0) }
    }
    // `initial`: a scene that is active from its first moment changes no phase, and a tap waits for the hub this reads.
    .onChange(of: scenePhase, initial: true) { _, phase in
      guard phase == .active || phase == .background else { return }
      Task {
        await WatchPairingStatus.shared.load()
        if phase == .active {
          await WatchHub.shared.refreshAllIfDue()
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
