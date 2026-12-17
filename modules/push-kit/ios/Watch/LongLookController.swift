import SwiftUI
import UserNotifications
import WatchKit

/// The custom notification scene of the product categories (the phone's dynamic and media categories). The probe
/// category keeps its own controller, `ProbeNotificationController`.
final class LongLookController: WKUserNotificationHostingController<LongLookView> {
  private let model = LongLookModel()

  override var body: LongLookView { LongLookView(model: model) }

  override func didReceive(_ notification: UNNotification) {
    let snapshot = LongLookSnapshot(notification)
    // The payload carries neither a send time nor a time to live yet, so a missed notification cannot be told apart:
    // both stay nil until the hub adds them.
    let missed = WatchLongLook.isMissed(sentAt: nil, ttlSeconds: nil, now: Date())
    let dropped = WatchLongLook.droppedActionIdentifiers(userInfo: snapshot.userInfo, missed: missed)
    if !dropped.isEmpty { notificationActions = notificationActions.filter { !dropped.contains($0.identifier) } }
    Task { @MainActor [model] in model.received(snapshot, missed: missed) }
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
