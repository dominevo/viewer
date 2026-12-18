import SwiftUI
import UserNotifications
import WatchKit

/// The custom notification scene of the product categories (the phone's dynamic and media categories). The probe
/// category keeps its own controller, `ProbeNotificationController`.
final class LongLookController: WKUserNotificationHostingController<LongLookView> {
  private let model = LongLookModel()

  override var body: LongLookView { LongLookView(model: model) }

  /// Without this the system forwards every tap in the long look to the app (it opens), and the strip, retry, rows
  /// and Live tile never see it.
  override class var isInteractive: Bool { true }

  override func didReceive(_ notification: UNNotification) {
    let snapshot = LongLookSnapshot(notification)
    // The service extension copied the hub's send time and lifetime into `userInfo`; a hub that sends neither leaves
    // the notification "not missed".
    let delivery = DeliveryHandOver.facts(fromUserInfo: snapshot.userInfo)
    let missed = WatchLongLook.isMissed(facts: delivery, now: Date())
    let dropped = WatchLongLook.droppedActionIdentifiers(userInfo: snapshot.userInfo, missed: missed)
    if !dropped.isEmpty { notificationActions = notificationActions.filter { !dropped.contains($0.identifier) } }
    Task { @MainActor [model] in model.received(snapshot, missed: missed, delivery: delivery) }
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

  private static func value(_ key: String, fallback: String) -> String {
    (Bundle.main.object(forInfoDictionaryKey: key) as? String) ?? fallback
  }
}
