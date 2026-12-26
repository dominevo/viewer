import Foundation
import UserNotifications

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// What a tap in the notification's long look asks the app to open (planning#1467). Pure decisions only: the long look
/// records the choice, the app takes it when the system's default action opens it, and the home lands it
/// (`plan`). It waits beside the taps of the widgets in `WatchOpenings`.

public enum WatchNotificationChoice: String, Equatable {
  /// "Open device": the live view of a camera, the page of any other device.
  case device
  /// "Open notification": the notification's own page in the app.
  case page
  /// "Review": the detection review, over the notification's own page.
  case review
}

/// One notification and what was chosen for it. `kind` is what the long look knew about the device when it was tapped;
/// nil means unknown, and the app asks the hub rather than guessing.
public struct WatchNotificationLink: Equatable {
  public let notificationId: String
  public let choice: WatchNotificationChoice
  public let deviceId: Int?
  public let kind: String?
  /// The hub the notification came from: media, device and actions go there, not to whichever hub the app shows.
  public let hub: WatchHubTarget

  public init(notificationId: String, choice: WatchNotificationChoice, deviceId: Int?, kind: String?, hub: WatchHubTarget) {
    self.notificationId = notificationId
    self.choice = choice
    self.deviceId = deviceId
    self.kind = kind
    self.hub = hub
  }
}

/// A recorded choice with its time (seconds since 1970).
public struct WatchNotificationRecord: Equatable {
  public let link: WatchNotificationLink
  public let at: Double

  public init(link: WatchNotificationLink, at: Double) {
    self.link = link
    self.at = at
  }
}

public enum WatchNotificationOpen {
  /// How long a recorded choice waits for the system to open the app with the default action.
  public static let choiceLifetime: Double = 60

  /// "Open device" is shown only when the notification names a device.
  public static func offersDevice(deviceId: Int?) -> Bool { (deviceId ?? 0) > 0 }

  /// "Review" is shown only when the push carried a well-formed review reference.
  public static func offersReview(userInfo: [AnyHashable: Any]) -> Bool { ReviewHandOver.path(fromUserInfo: userInfo) != nil }

  /// Where the app goes.
  public enum Opening: Equatable {
    case page(String)
    /// The review; Back leads to the notification's page.
    case review(String)
    /// A camera: the live view full screen.
    case live(device: Int, hub: WatchHubTarget)
    /// Any other device: its page.
    case device(Int, hub: WatchHubTarget)
    /// The device's kind is not known: the app asks the hub, then calls `afterLookup`.
    case lookup(device: Int, hub: WatchHubTarget, notificationId: String)
  }

  public static func opening(_ link: WatchNotificationLink) -> Opening {
    if link.choice == .review { return .review(link.notificationId) }
    guard link.choice == .device, offersDevice(deviceId: link.deviceId), let device = link.deviceId else {
      return .page(link.notificationId)
    }
    guard let kind = link.kind else { return .lookup(device: device, hub: link.hub, notificationId: link.notificationId) }
    return kind == "camera" ? .live(device: device, hub: link.hub) : .device(device, hub: link.hub)
  }

  /// The opening once the hub named the kind; a lookup that found nothing lands on the page, never on a guess.
  public static func afterLookup(_ link: WatchNotificationLink, kind: String?) -> Opening {
    guard let kind else { return .page(link.notificationId) }
    return opening(
      WatchNotificationLink(
        notificationId: link.notificationId, choice: link.choice, deviceId: link.deviceId, kind: kind, hub: link.hub))
  }

  /// The catalog key of an in-app action button, by what the action does.
  public static func actionGlyph(for type: ActionType) -> String {
    switch type {
    case .snooze: return "bell-off"
    case .postpone: return "clock"
    case .delete: return "trash-2"
    default: return "check"
    }
  }

  /// A button the app page can run itself: a typed action (the hub accepts it with the notification's own capability) or a
  /// signed-URL background call (the signature in the URL is the authority, no credential needed; `ActionExecutor` sends
  /// it with none). An API button needs the phone's credentials and stays on the phone; a rule's button needs the watch's own
  /// (`rules`).
  public static func runsOnWatch(_ action: ActionModel, missed: Bool) -> Bool {
    guard action.title != nil, WatchLongLook.keepsAction(action.type, missed: missed) else { return false }
    switch action.resolve(hasToken: false, hasHubAccess: true) {
    case .hubAction, .backgroundCall: return action.type != .openNotification
    default: return false
    }
  }

  /// What the page offers and how many buttons stay on the phone. A delivery past its lifetime is missed: it
  /// offers the mute durations alone, and nothing is said about the phone. Their capability outlives the delivery (the hub
  /// takes it for an hour at least); one refused later shows as failed. A typed action with no capability or hub address in the payload cannot be accepted.
  /// `drawn`: the alarm's own buttons, which the page draws elsewhere: neither offered again here nor "on the phone".
  /// `rules`: the rule's buttons the watch can send (`rules(userInfo:hub:unlocked:)`). `proves`: whether another button that
  /// requires an unlocked device can be offered, because the wearer can be asked for the proof.
  public static func split(
    _ buttons: [ButtonRecord], missed: Bool, hasAccess: Bool, drawn: Set<String> = [], rules: Set<String> = [], proves: Bool = true
  ) -> (run: [ButtonRecord], leftToPhone: Int) {
    var run: [ButtonRecord] = []
    var left = 0
    for button in buttons where !drawn.contains(button.identifier) {
      let rule = !missed && rules.contains(button.identifier)
      guard rule || (runsOnWatch(button.action, missed: false) && (proves || !button.action.authenticationRequired)) else {
        left += 1
        continue
      }
      if missed && !(MuteGroup.isDuration(button.action) && hasAccess) { continue }
      if button.action.typed && !hasAccess { left += 1 } else { run.append(button) }
    }
    return (run, left)
  }

  /// A plain tap, or the system's "Mute" when the long look left it there: the page has the durations.
  public static func isOpening(_ actionIdentifier: String) -> Bool {
    actionIdentifier == UNNotificationDefaultActionIdentifier || actionIdentifier == MuteGroup.openId
  }

  /// Only a product category opens the page; any other (the probe's) opens the app as it always did.
  public static func opensPage(category: String, productCategories: Set<String>) -> Bool {
    productCategories.contains(category)
  }

  /// What the home does for an opening, decided apart from the views. A live view already up is ended first, whatever
  /// opens next, so a page or a device never sits hidden under the live sheet and the old session never outlives it.
  public struct Plan: Equatable {
    public struct Live: Equatable {
      public let device: Int
      public let hub: WatchHubTarget
      public init(device: Int, hub: WatchHubTarget) {
        self.device = device
        self.hub = hub
      }
    }
    public let endsLive: Bool
    /// The whole navigation path to set (the home, then the page), or nil to leave it.
    public let path: [WatchRoute]?
    public let live: Live?

    public init(endsLive: Bool, path: [WatchRoute]?, live: Live?) {
      self.endsLive = endsLive
      self.path = path
      self.live = live
    }
  }

  public static func plan(_ opening: Opening, liveUp: Bool) -> Plan {
    switch opening {
    case .page(let id): return Plan(endsLive: liveUp, path: [.notification(id)], live: nil)
    case .review(let id): return Plan(endsLive: liveUp, path: [.notification(id), .notificationReview(id)], live: nil)
    case .device(let id, let hub): return Plan(endsLive: liveUp, path: [.notifiedDevice(id, hub: hub)], live: nil)
    case .live(let device, let hub): return Plan(endsLive: liveUp, path: [], live: Plan.Live(device: device, hub: hub))
    case .lookup: return Plan(endsLive: false, path: nil, live: nil)
    }
  }

  /// Whether this notification's page sits right under its own review, so that Back returns to it. Read from the path: the
  /// review may have been opened from the page or from the long look.
  public static func isUnderReview(_ id: String, path: [WatchRoute]) -> Bool {
    path.suffix(2) == [.notification(id), .notificationReview(id)]
  }

  /// The path once this notification's page is done, or nil while it stays: what `runs` and the screens over the page say, and
  /// the path. A review opened over it is not closed under the person; the page goes when they come back to it.
  public static func closingPage(
    _ id: String, path: [WatchRoute], runs: WatchNotificationRuns, liveUp: Bool, confirming: Bool
  ) -> [WatchRoute]? {
    guard runs.closes(liveUp: liveUp, confirming: confirming), path.last == .notification(id) else { return nil }
    return Array(path.dropLast())
  }

  /// The path once this notification's review is complete, or nil while it stays: the review goes and the notification's
  /// page under it with it, as an accepted mute closes that page.
  public static func closingReview(_ id: String, path: [WatchRoute], complete: Bool) -> [WatchRoute]? {
    guard complete, path.last == .notificationReview(id) else { return nil }
    return Array(path.dropLast(isUnderReview(id, path: path) ? 2 : 1))
  }

  /// The recorded choice for this opening, or nil: another notification's choice, a stale one and none at all all read
  /// as the default (the notification's page).
  public static func choice(recorded: WatchNotificationRecord?, responseId: String, now: Double) -> WatchNotificationRecord? {
    guard let recorded, recorded.link.notificationId == responseId else { return nil }
    let age = now - recorded.at
    return age >= -5 && age <= choiceLifetime ? recorded : nil
  }
}

/// The recorded choice, kept across the gap between the long look (which records it) and the app's opening (which takes
/// it, possibly on a cold start). One slot: a new choice replaces the old; `take` empties it whatever it finds.
public struct WatchNotificationChoiceStore {
  private let defaults: UserDefaults
  private static let key = "watch.notificationOpen"

  public init(defaults: UserDefaults = .standard) { self.defaults = defaults }

  /// False when nothing was recorded: a hub that is only "the active one" is not a name, and by the time the app opens
  /// the active hub may be another.
  @discardableResult
  public func record(_ record: WatchNotificationRecord) -> Bool {
    guard let hub = Self.hubKey(record.link.hub) else { return false }
    var entry: [String: Any] = [
      "id": record.link.notificationId, "choice": record.link.choice.rawValue, "hub": hub, "at": record.at,
    ]
    if let device = record.link.deviceId { entry["device"] = device }
    if let kind = record.link.kind { entry["kind"] = kind }
    defaults.set(entry, forKey: Self.key)
    return true
  }

  /// Exactly once: the slot is emptied by every call, so a choice that did not match is not left to hijack a later one.
  public func take(for notificationId: String, now: Double) -> WatchNotificationRecord? {
    let entry = defaults.dictionary(forKey: Self.key)
    defaults.removeObject(forKey: Self.key)
    return WatchNotificationOpen.choice(recorded: entry.flatMap(Self.decode), responseId: notificationId, now: now)
  }

  private static func decode(_ entry: [String: Any]) -> WatchNotificationRecord? {
    guard let id = entry["id"] as? String, let raw = entry["choice"] as? String,
      let choice = WatchNotificationChoice(rawValue: raw), let at = entry["at"] as? Double,
      let hub = hub(from: entry["hub"] as? String)
    else { return nil }
    return WatchNotificationRecord(
      link: WatchNotificationLink(
        notificationId: id, choice: choice, deviceId: entry["device"] as? Int, kind: entry["kind"] as? String, hub: hub),
      at: at)
  }

  private static func hubKey(_ hub: WatchHubTarget) -> String? {
    switch hub {
    case .active: return nil
    case .none: return "none"
    case .hub(let id): return id.isEmpty ? nil : "hub:\(id)"
    }
  }

  /// nil for a missing or malformed key: the record is refused, never read as the active hub.
  private static func hub(from key: String?) -> WatchHubTarget? {
    if key == "none" { return WatchHubTarget.none }
    guard let key, key.hasPrefix("hub:"), key.count > 4 else { return nil }
    return .hub(String(key.dropFirst(4)))
  }
}

/// The notifications the app was opened with, until the home has landed them: the pending link (read without being
/// consumed, so a rebuilt home reads it again; claimed once when it is resolved; dropped when too old) and the content
/// of the last few notifications, which their pages read by identifier.
public struct WatchNotificationShelf<Content> {
  /// How long an unclaimed link waits before it is dropped: a stale opening never lands later.
  public static var linkLifetime: Double { 120 }

  private var held: (link: WatchNotificationLink, at: Double)?
  private var contents: [(id: String, content: Content)] = []
  private let kept: Int

  public init(kept: Int = 4) { self.kept = max(kept, 1) }

  public mutating func offer(_ link: WatchNotificationLink, content: Content?, now: Double) {
    held = (link, now)
    guard let content else { return }
    contents.removeAll { $0.id == link.notificationId }
    contents.append((link.notificationId, content))
    if contents.count > kept { contents.removeFirst(contents.count - kept) }
  }

  public mutating func pending(now: Double) -> WatchNotificationLink? {
    guard let held else { return nil }
    if now - held.at > Self.linkLifetime {
      self.held = nil
      return nil
    }
    return held.link
  }

  /// Something newer was asked for: this link never lands. The contents stay for the pages that are open.
  public mutating func drop() { held = nil }

  /// True once for the link that is pending now; a link replaced by a later one, or already claimed, is not.
  public mutating func claim(_ link: WatchNotificationLink) -> Bool {
    guard let held, held.link == link else { return false }
    self.held = nil
    return true
  }

  public func content(for id: String) -> Content? { contents.first { $0.id == id }?.content }
}
