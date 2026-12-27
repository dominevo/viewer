import SwiftUI
import UserNotifications
import WatchKit

/// The custom notification scene of the product categories (the phone's dynamic and media categories). The probe
/// category keeps its own controller, `ProbeNotificationController`.
final class LongLookController: WKUserNotificationHostingController<LongLookHost> {
  private let stage = LongLookStage()
  /// The system's buttons of this notification, and what was made of them.
  private var list = WatchSystemList()

  override var body: LongLookHost {
    LongLookHost(stage: stage) { [weak self] in self?.performDismissAction() }
  }

  /// Without this the system forwards every tap in the long look to the app (it opens), and the strip, retry, rows
  /// and Live tile never see it.
  override class var isInteractive: Bool { true }

  override func didReceive(_ notification: UNNotification) {
    let snapshot = LongLookSnapshot(notification)
    // The service extension copied the hub's send time and lifetime into `userInfo`; a hub that sends neither leaves
    // the notification "not missed".
    let (delivery, missed) = LongLookModel.facts(of: snapshot)
    let previous = list.buttons
    let buttons = setButtons(snapshot, buttonless: notification.request.content.categoryIdentifier == LongLookCategories.media, missed: missed)
    if buttons.replaces(previous) { stage.startOver() }
    let rule = WatchAlarmSend.sender(userInfo: snapshot.userInfo)
    let send = WatchAlarmSend.sender(userInfo: snapshot.userInfo, rule: rule, delivered: snapshot.requestId)
    let (model, actions, alarm) = (stage.shown.model, stage.shown.actions, stage.shown.alarm)
    Task { @MainActor in
      alarm.load(buttons.alarm, key: buttons.key, missed: missed, send: rule)
      actions.load(buttons.body, key: buttons.key, send: send)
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

  /// Set once per delivery and not touched again: what the person opens in the body never changes the system's list.
  private func setButtons(_ snapshot: LongLookSnapshot, buttonless: Bool, missed: Bool) -> WatchLongLookButtons {
    let hub = WatchAlarmSend.hub(of: snapshot.userInfo)
    // One that asks for the unlock leaves the system's list only if the watch is proven unlocked now, and is proven again at
    // the tap. One proof for the whole notification: it is waited for.
    lazy var isUnlocked = WatchLock.isProvenSilently()
    func plan(given: [String], previous: WatchLongLookButtons?) -> WatchLongLookButtons {
      WatchLongLookButtons.plan(
        given: given, previous: previous, request: snapshot.requestId, userInfo: snapshot.userInfo, missed: missed,
        alarm: { AlarmButtons.onWatch(userInfo: snapshot.userInfo, hub: hub, unlocked: { isUnlocked }) },
        rules: { WatchNotificationOpen.rules(userInfo: snapshot.userInfo, hub: hub, unlocked: { isUnlocked }) })
    }
    let (next, actions) = list.received(
      found: notificationActions, buttonless: buttonless, userInfo: snapshot.userInfo, plan: plan(given:previous:))
    if let actions { notificationActions = actions }
    return next
  }

  override func willActivate() {
    super.willActivate()
    Task { @MainActor [stage] in stage.shown.model.sceneActive() }
  }

  override func didDeactivate() {
    super.didDeactivate()
    Task { @MainActor [stage] in stage.shown.model.sceneEnded() }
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
