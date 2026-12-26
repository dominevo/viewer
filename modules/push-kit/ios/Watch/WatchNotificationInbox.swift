import Foundation
import UserNotifications
import os

/// Where what the system opened the app with waits for the home: a notification (planning#1467) or the tap of a widget
/// (planning#1654). It is put here possibly before any view exists (a cold start); `WatchHomeView` reads it and claims it once it
/// has landed it. It is read without being consumed, so a home rebuilt in the meantime
/// reads it again; it is dropped when too old, and the latest of the two wins. The shelf (`WatchOpenings`, WatchCore) holds the
/// decisions.
@MainActor
final class WatchNotificationInbox: ObservableObject {
  static let shared = WatchNotificationInbox()
  private let log = Logger(subsystem: "watch", category: "notification-open")
  private static let lastHubKey = "watch.links.lastHub"
  private var shelf = WatchOpenings<LongLookSnapshot>()
  /// A mirror of what waits on the shelf, so the home reacts to a new one.
  @Published private(set) var pending: WatchWaitingOpening?

  private static var now: Double { Date().timeIntervalSince1970 }

  /// The tap of a widget opened the app. Its device is one of the active hub's; on a watch that lost its pairing, of the last hub it
  /// had, so another hub paired next does not open its own device of that number.
  func open(_ url: URL) {
    guard let target = WatchDeepLink.parse(url) else { return }
    shelf.offer(target, hub: WatchHub.shared.activeHubId() ?? UserDefaults.standard.string(forKey: Self.lastHubKey), now: Self.now)
    mirror()
  }

  func remember(hubId: String?) {
    if let hubId { UserDefaults.standard.set(hubId, forKey: Self.lastHubKey) }
  }

  private func mirror() {
    let latest = shelf.latest(now: Self.now)
    if latest != pending { pending = latest }
  }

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
    mirror()
  }

  /// A link from a page that is already open: the same hand-over as the system's opening.
  func offer(_ link: WatchNotificationLink) {
    shelf.offer(link, content: nil, now: Self.now)
    mirror()
  }

  /// What the home of `hub` has to land, or nil (none, too old, or a widget's tap of another hub).
  func current(on hub: WatchShownHub) -> WatchWaitingOpening? {
    let waiting = shelf.waiting(on: hub, now: Self.now)
    mirror()
    return waiting
  }

  /// The home opened the widget's device, or the person left the page it waited on.
  func settle(_ link: WatchHeldLink) {
    shelf.settle(link)
    mirror()
  }

  /// The home landed it (or gave up and logged): true once.
  func claim(_ link: WatchNotificationLink) -> Bool {
    let claimed = shelf.claim(link)
    if claimed { mirror() } else { log.notice("notification open not landed: replaced or already claimed") }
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
