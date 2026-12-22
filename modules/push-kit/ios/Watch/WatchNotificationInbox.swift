import Foundation
import UserNotifications
import os

/// Where a notification the system opened the app with waits for the home (planning#1467). The delegate puts the opening
/// here, possibly before any view exists (a cold start); `WatchHomeView` takes it once and lands it through the one
/// deep-link mechanism. It holds the notification's content for the page, which reads it by identifier.
@MainActor
final class WatchNotificationInbox: ObservableObject {
  static let shared = WatchNotificationInbox()
  private let log = Logger(subsystem: "watch", category: "notification-open")
  @Published private(set) var pending: WatchNotificationLink?
  /// The few notifications a page may still be asked for; the oldest leave first.
  private var snapshots: [(id: String, snapshot: LongLookSnapshot)] = []
  private static let kept = 4

  /// The system opened the app with the default action for this notification. The long look's recorded choice, if it
  /// is this notification's and fresh, decides; anything else is the notification's page.
  func open(_ snapshot: LongLookSnapshot, store: WatchNotificationChoiceStore = WatchNotificationChoiceStore()) {
    let recorded = store.take(for: snapshot.requestId, now: Date().timeIntervalSince1970)
    let link =
      recorded?.link
      ?? WatchNotificationLink(
        notificationId: snapshot.requestId, choice: .page, deviceId: nil, kind: nil,
        hub: WatchHub.shared.target(forBase: snapshot.userInfo[PushKitUserInfo.hub] as? String))
    snapshots.removeAll { $0.id == snapshot.requestId }
    snapshots.append((snapshot.requestId, snapshot))
    if snapshots.count > Self.kept { snapshots.removeFirst(snapshots.count - Self.kept) }
    log.notice("notification open choice=\(link.choice.rawValue, privacy: .public) recorded=\(recorded != nil, privacy: .public)")
    pending = link
  }

  /// A link from a page that is already open: the same single hand-over as the system's opening.
  func offer(_ link: WatchNotificationLink) { pending = link }

  /// Handed over once.
  func take() -> WatchNotificationLink? {
    defer { pending = nil }
    return pending
  }

  func snapshot(for id: String) -> LongLookSnapshot? { snapshots.first { $0.id == id }?.snapshot }
}

/// The watch app's notification delegate. Its one job is the default action, which the long look asks for with
/// `performNotificationDefaultAction()` (or the system delivers on a plain tap). It presents nothing: without a
/// `willPresent` the foreground behaviour is the system's, as it was before the delegate existed.
final class WatchNotificationResponder: NSObject, UNUserNotificationCenterDelegate {
  static let shared = WatchNotificationResponder()
  private let log = Logger(subsystem: "watch", category: "notification-open")

  func install() { UNUserNotificationCenter.current().delegate = self }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    guard response.actionIdentifier == UNNotificationDefaultActionIdentifier else {
      // A button of the long look is the system's (it runs on the phone); nothing of it is the app's.
      log.notice("notification response ignored: not the default action")
      completionHandler()
      return
    }
    let snapshot = LongLookSnapshot(response.notification)
    Task { @MainActor in
      WatchNotificationInbox.shared.open(snapshot)
      completionHandler()
    }
  }
}

/// Asks the hub which kind of device an id is, when the notification did not say: the detail read names it. nil when it
/// could not be answered, and the caller lands on the page instead of guessing.
enum WatchDeviceKindLookup {
  private static let log = Logger(subsystem: "watch", category: "notification-open")

  static func kind(of deviceId: Int, hub: WatchHubTarget) async -> String? {
    let locale = WatchTilesWire.locale()
    let result = await WatchHub.shared.authorized(hub: hub, maxBody: 256 * 1024, plane: .controls) { base, token in
      WatchTilesWire.detailRequest(hub: base, token: token, deviceId: deviceId, locale: locale, ifChangedSince: nil)
    }
    guard case .response(let data, let http) = result,
      case .detail(let detail, _) = WatchTilesWire.decodeDetail(status: http.statusCode, data: data)
    else {
      log.notice("device kind not resolved")
      return nil
    }
    return detail.tile.kind
  }
}
