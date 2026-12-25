import Foundation
import UserNotifications
import os

/// Where a notification the system opened the app with waits for the home (planning#1467). The delegate puts the opening
/// here, possibly before any view exists (a cold start); `WatchHomeView` reads it and claims it once it has landed it
/// through the one deep-link mechanism. A link is read without being consumed, so a home rebuilt in the meantime reads it
/// again; it is dropped when too old. The shelf (WatchCore) holds the decisions.
@MainActor
final class WatchNotificationInbox: ObservableObject {
  static let shared = WatchNotificationInbox()
  private let log = Logger(subsystem: "watch", category: "notification-open")
  private var shelf = WatchNotificationShelf<LongLookSnapshot>()
  /// A mirror of the shelf's pending link, so the home reacts to a new one.
  @Published private(set) var pending: WatchNotificationLink?

  private static var now: Double { Date().timeIntervalSince1970 }

  /// The system opened the app with the default action for this notification. The long look's recorded choice, if it
  /// is this notification's and fresh, decides; anything else is the notification's page.
  func open(_ snapshot: LongLookSnapshot, store: WatchNotificationChoiceStore = WatchNotificationChoiceStore()) {
    let recorded = store.take(for: snapshot.requestId, now: Self.now)
    let link =
      recorded?.link
      ?? WatchNotificationLink(
        notificationId: snapshot.requestId, choice: .page, deviceId: nil, kind: nil,
        hub: WatchHub.shared.resolvedTarget(forBase: snapshot.userInfo[PushKitUserInfo.hub] as? String))
    log.notice("notification open choice=\(link.choice.rawValue, privacy: .public) recorded=\(recorded != nil, privacy: .public)")
    shelf.offer(link, content: snapshot, now: Self.now)
    pending = link
  }

  /// A link from a page that is already open: the same hand-over as the system's opening.
  func offer(_ link: WatchNotificationLink) {
    shelf.offer(link, content: nil, now: Self.now)
    pending = link
  }

  /// The link waiting to be landed, or nil (none, or too old).
  func current() -> WatchNotificationLink? {
    let link = shelf.pending(now: Self.now)
    if link != pending { pending = link }
    return link
  }

  /// The home landed it (or gave up and logged): true once.
  func claim(_ link: WatchNotificationLink) -> Bool {
    let claimed = shelf.claim(link)
    if claimed { pending = nil } else { log.notice("notification open not landed: replaced or already claimed") }
    return claimed
  }

  func snapshot(for id: String) -> LongLookSnapshot? { shelf.content(for: id) }
}

/// The watch app's notification delegate. Its one job is the default action of a product notification, which the long
/// look asks for with `performNotificationDefaultAction()` (or the system delivers on a plain tap), and the system's "Mute". Any
/// other category (the probe's) and any other button only open the app, as before the delegate existed. It presents nothing: without a
/// `willPresent` the foreground behaviour is the system's.
final class WatchNotificationResponder: NSObject, UNUserNotificationCenterDelegate {
  static let shared = WatchNotificationResponder()
  private let log = Logger(subsystem: "watch", category: "notification-open")

  func install() { UNUserNotificationCenter.current().delegate = self }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let category = response.notification.request.content.categoryIdentifier
    guard WatchNotificationOpen.isOpening(response.actionIdentifier),
      WatchNotificationOpen.opensPage(category: category, productCategories: LongLookCategories.all)
    else {
      log.notice("notification response ignored: not a product default action")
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
