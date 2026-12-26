import Foundation
import UserNotifications

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The buttons of a notification that the watch runs itself, on the app's page and in the long look: where each one is, and
/// when an accepted mute closes the notification (planning#1557). Pure; the views draw it and the model feeds it.
public struct WatchNotificationRuns: Equatable {
  public enum Phase: Equatable { case idle, running, done, failed }

  private var phases: [String: Phase] = [:]
  /// The hub accepted a mute, and nothing has failed since.
  private var muted = false

  public init() {}

  public func phase(of id: String) -> Phase { phases[id] ?? .idle }

  /// False while the button is already running: a second tap sends nothing.
  public mutating func begin(_ id: String) -> Bool {
    guard phase(of: id) != .running else { return false }
    phases[id] = .running
    return true
  }

  /// A failure keeps the notification open, also after an accepted mute: the person has to see it.
  public mutating func finish(_ button: ButtonRecord, outcome: ActionOutcome) {
    let accepted = outcome == .completed
    phases[button.identifier] = accepted ? .done : .failed
    if !accepted { muted = false } else if MuteGroup.isDuration(button.action) { muted = true }
  }

  /// The person left and what was running was cancelled: no button stays "running" with nobody to finish it.
  public mutating func cancelRunning() { phases = phases.filter { $0.value != .running } }

  /// What the closed "Mute" shows for the durations it hides, so a failure is not lost behind "Back".
  public func mutePhase(of buttons: [ButtonRecord]) -> Phase {
    let hidden = buttons.filter { MuteGroup.isDuration($0.action) }.map { phase(of: $0.identifier) }
    return hidden.contains(.running) ? .running : hidden.contains(.failed) ? .failed : .idle
  }

  /// Whether the notification closes now: a mute was accepted, no other action is still running (closing would cancel it),
  /// and the person is not in the live view or answering a confirmation over it.
  public func closes(liveUp: Bool, confirming: Bool) -> Bool {
    muted && !phases.values.contains(.running) && !liveUp && !confirming
  }

  /// The one way a button runs on the watch: the notification's own capability, no stored credential.
  /// `delivered` is the system's id of a notification still in the watch's list: an accepted mute takes it off, as the
  /// system's own button did. The page passes none, the tap that opened it already took it off.
  public static func run(
    _ button: ButtonRecord, userInfo: [AnyHashable: Any], http: HTTPSending, delivered: String? = nil,
    removeDelivered: ([String]) -> Void = { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: $0) }
  ) async -> ActionOutcome {
    let outcome = await ActionExecutor(intents: nil, http: http, credentials: nil).execute(
      button.action, notificationId: ActionExecutor.notificationId(userInfo), tapURL: nil,
      pushAction: PushActionAccess(userInfo: userInfo))
    if let delivered, outcome == .completed, MuteGroup.isDuration(button.action) { removeDelivered([delivered]) }
    return outcome
  }
}

/// Which system buttons stay under the long look, and which mute durations its body draws behind "Mute" (planning#1557).
/// The system's list is set once per delivery and never depends on what the person opens.
public struct WatchLongLookButtons: Equatable {
  public let request: String
  /// The system's own list for this notification.
  public let all: [String]
  /// What is left to the system.
  public let shown: [String]
  /// Drawn in the body; empty leaves the durations to the system, as plain buttons.
  public let durations: [ButtonRecord]
  /// The alarm's own buttons, drawn in the body as they were at the delivery; nil leaves them all to the system.
  public let alarm: AlarmButtons?
  /// The delivery they belong to: the same request can come back with another one.
  let delivery: String?
  /// The notification's own buttons, codes included: with others the body draws again.
  let records: [ButtonRecord]
  /// This notification as it is on screen.
  public var key: String { "\(request) \(delivery ?? "")" }

  /// `given` is the list as the controller finds it: on a second delivery of the same notification that can be the list it set
  /// itself, and then the first one is kept, or the buttons removed from it would be lost. `alarm` is asked once per
  /// delivery: what the body drew the first time it keeps, so a button is always in one place and only there. The same
  /// delivery with other buttons or codes is drawn anew: the old codes are not this notification's.
  public static func plan(
    given: [String], previous: WatchLongLookButtons?, request: String, userInfo: [AnyHashable: Any], missed: Bool,
    alarm: () -> AlarmButtons? = { nil }
  ) -> WatchLongLookButtons {
    let records = ButtonRecord.decode(userInfo: userInfo)
    let ids = Set(records.map(\.identifier))
    let all = previous.flatMap { previous -> [String]? in
      guard previous.request == request, previous.shown == given else { return nil }
      // A button the notification no longer has does not come back.
      let gone = Set(previous.records.map(\.identifier)).subtracting(ids)
      return previous.all.filter { !gone.contains($0) }
    } ?? given
    let durations = bodyDurations(userInfo: userInfo)
    let delivery = ActionExecutor.notificationId(userInfo)
    let kept = previous.flatMap { $0.request == request && $0.delivery == delivery && $0.records == records ? $0.alarm : nil }
    let alarm = kept ?? alarm()
    var removed = WatchLongLook.droppedActionIdentifiers(userInfo: userInfo, missed: missed).union(durations.map(\.identifier))
      .union(alarm?.inside ?? [])
    // The system's one "Mute" stays only for durations that are nowhere else: its tap opens the page, which has them.
    let own = records.filter { MuteGroup.isDuration($0.action) }.map(\.identifier)
    if !durations.isEmpty || own.allSatisfy(all.contains) { removed.insert(MuteGroup.openId) }
    return WatchLongLookButtons(request: request, all: all, shown: all.filter { !removed.contains($0) }, durations: durations, alarm: alarm,
      delivery: delivery, records: records)
  }

  /// Whether the controller, used again, now shows another notification: its text, media and buttons all start over together.
  public func replaces(_ previous: WatchLongLookButtons?) -> Bool {
    previous.map { $0.key != key || $0.records != records } ?? false
  }

  /// Only what the watch can send itself: the push must carry the hub's address, its capability and the delivery. A missed one
  /// keeps them: the hub takes a mute for an hour at least, and one it refuses shows as failed. One that asks for an unlock stays with the system, which is what enforces it. A single duration is not grouped.
  /// Read from the notification and not from the system's list, which may hold one "Mute" in their place.
  private static func bodyDurations(userInfo: [AnyHashable: Any]) -> [ButtonRecord] {
    guard MuteGroup.canBeSentByWatch(userInfo: userInfo) else { return [] }
    let records = ButtonRecord.decode(userInfo: userInfo).filter { !$0.action.authenticationRequired }
    return MuteGroup.isGrouped(records) ? records.filter { MuteGroup.isDuration($0.action) } : []
  }
}
