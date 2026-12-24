import SwiftUI
import UserNotifications
import WatchKit

/// The custom notification scene of the product categories (the phone's dynamic and media categories). The probe
/// category keeps its own controller, `ProbeNotificationController`.
final class LongLookController: WKUserNotificationHostingController<LongLookView> {
  private let model = LongLookModel()
  /// The system's buttons of the notification on screen before "Mute" hid any, and what they were set to.
  private var buttons: (request: String, all: [UNNotificationAction], shown: [String])?

  override var body: LongLookView { LongLookView(model: model) }

  /// Without this the system forwards every tap in the long look to the app (it opens), and the strip, retry, rows
  /// and Live tile never see it.
  override class var isInteractive: Bool { true }

  override func didReceive(_ notification: UNNotification) {
    let snapshot = LongLookSnapshot(notification)
    // The service extension copied the hub's send time and lifetime into `userInfo`; a hub that sends neither leaves
    // the notification "not missed".
    let (delivery, missed) = LongLookModel.facts(of: snapshot)
    let dropped = WatchLongLook.droppedActionIdentifiers(userInfo: snapshot.userInfo, missed: missed)
    if !dropped.isEmpty { notificationActions = notificationActions.filter { !dropped.contains($0.identifier) } }
    let offersMute = groupMute(snapshot)
    Task { @MainActor [model] in
      model.onChoosingMute = { [weak self] choosing in self?.showButtons(choosingMute: choosing, userInfo: snapshot.userInfo) }
      model.offerMute(offersMute, for: snapshot.requestId)
      // The long look is interactive, so a tap never opens the app by itself: the choice is recorded against this
      // notification, then the system's default action opens the app, whose delegate takes the choice once.
      model.onOpen = { [weak self] link in
        // A choice that cannot be recorded (no hub named) still opens the app, on the notification's page.
        WatchNotificationChoiceStore().record(WatchNotificationRecord(link: link, at: Date().timeIntervalSince1970))
        self?.performNotificationDefaultAction()
      }
      model.received(snapshot, missed: missed, delivery: delivery)
    }
  }

  /// Puts the durations behind the body's "Mute". False when the system shows none.
  private func groupMute(_ snapshot: LongLookSnapshot) -> Bool {
    let given = notificationActions
    // The same notification again may come with the list this controller set, not the system's.
    let all =
      buttons.flatMap { $0.request == snapshot.requestId && $0.shown == given.map(\.identifier) ? $0.all : nil } ?? given
    buttons = (snapshot.requestId, all, given.map(\.identifier))
    guard WatchLongLook.offersMute(all.map(\.identifier), userInfo: snapshot.userInfo) else { return false }
    showButtons(choosingMute: false, userInfo: snapshot.userInfo)
    return true
  }

  /// The system's buttons can be changed at any time after `didReceive`; a duration stays the system button it was.
  private func showButtons(choosingMute: Bool, userInfo: [AnyHashable: Any]) {
    guard let all = buttons?.all else { return }
    let shown = WatchLongLook.systemActions(all.map(\.identifier), userInfo: userInfo, choosingMute: choosingMute)
    buttons?.shown = shown
    notificationActions = all.filter { shown.contains($0.identifier) }
  }

  override func willActivate() {
    super.willActivate()
    Task { @MainActor [model] in model.sceneActive() }
  }

  override func didDeactivate() {
    super.didDeactivate()
    Task { @MainActor [model] in model.sceneEnded() }
  }
}

/// The category ids the phone registers; the plugin writes them into the watch's Info.plist next to the iOS ones.
enum LongLookCategories {
  static var dynamic: String { value("PushKitCategoryId", fallback: "push-kit-dynamic") }
  static var media: String { value("PushKitMediaCategoryId", fallback: "push-kit-dynamic-media") }

  static var all: Set<String> { [dynamic, media] }

  private static func value(_ key: String, fallback: String) -> String {
    (Bundle.main.object(forInfoDictionaryKey: key) as? String) ?? fallback
  }
}
