import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// What a tap in the notification's long look asks the app to open (planning#1467). Pure decisions only: the long look
/// records the choice, the app takes it when the system's default action opens it, and the home's one deep-link
/// mechanism (`WatchDeepLink`) lands it.

public enum WatchNotificationChoice: String, Equatable {
  /// "Open device": the live view of a camera, the page of any other device.
  case device
  /// "Open notification": the notification's own page in the app.
  case page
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

  /// Where the app goes.
  public enum Opening: Equatable {
    case page(String)
    /// A camera: the live view full screen.
    case live(device: Int, hub: WatchHubTarget)
    /// Any other device: its page.
    case device(Int, hub: WatchHubTarget)
    /// The device's kind is not known: the app asks the hub, then calls `afterLookup`.
    case lookup(device: Int, hub: WatchHubTarget, notificationId: String)
  }

  public static func opening(_ link: WatchNotificationLink) -> Opening {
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

  /// A button the app page can run itself: a typed action, which the hub accepts with the notification's own capability.
  /// A rule or API button needs the phone's credentials and stays on the phone.
  public static func runsOnWatch(_ action: ActionModel, missed: Bool) -> Bool {
    action.typed && action.type != .openNotification && action.title != nil
      && WatchLongLook.keepsAction(action.type, missed: missed)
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

  public func record(_ record: WatchNotificationRecord) {
    var entry: [String: Any] = [
      "id": record.link.notificationId, "choice": record.link.choice.rawValue, "hub": Self.hubKey(record.link.hub),
      "at": record.at,
    ]
    if let device = record.link.deviceId { entry["device"] = device }
    if let kind = record.link.kind { entry["kind"] = kind }
    defaults.set(entry, forKey: Self.key)
  }

  /// Exactly once: the slot is emptied by every call, so a choice that did not match is not left to hijack a later one.
  public func take(for notificationId: String, now: Double) -> WatchNotificationRecord? {
    let entry = defaults.dictionary(forKey: Self.key)
    defaults.removeObject(forKey: Self.key)
    return WatchNotificationOpen.choice(recorded: entry.flatMap(Self.decode), responseId: notificationId, now: now)
  }

  private static func decode(_ entry: [String: Any]) -> WatchNotificationRecord? {
    guard let id = entry["id"] as? String, let raw = entry["choice"] as? String,
      let choice = WatchNotificationChoice(rawValue: raw), let at = entry["at"] as? Double
    else { return nil }
    return WatchNotificationRecord(
      link: WatchNotificationLink(
        notificationId: id, choice: choice, deviceId: entry["device"] as? Int, kind: entry["kind"] as? String,
        hub: hub(from: entry["hub"] as? String)),
      at: at)
  }

  private static func hubKey(_ hub: WatchHubTarget) -> String {
    switch hub {
    case .active: return "active"
    case .none: return "none"
    case .hub(let id): return "hub:\(id)"
    }
  }

  private static func hub(from key: String?) -> WatchHubTarget {
    guard let key else { return .active }
    if key == "none" { return .none }
    if key.hasPrefix("hub:") { return .hub(String(key.dropFirst(4))) }
    return .active
  }
}
