import Foundation
import UserNotifications

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The buttons of a notification that the watch runs itself, on the app's page and in the long look: where each one is, and
/// when an accepted mute closes the notification (planning#1557). Where a button stands after a tap is the phone's
/// `AlarmButtons.Phase`, whatever the button. Pure; the views draw it and the model feeds it.
public struct WatchNotificationRuns: Equatable {
  public typealias Phase = AlarmButtons.Phase

  private var phases: [String: Phase] = [:]
  /// Rule buttons the hub answered: each code runs once, so sending one again can only be refused.
  private var spent: Set<String> = []
  /// The hub accepted a mute or took the notification away, and nothing has failed since.
  private var ended = false

  public init() {}

  public func phase(of id: String) -> Phase { phases[id] ?? .idle }

  public func isPressable(_ id: String) -> Bool { phase(of: id) != .sending && !spent.contains(id) }

  /// False when a tap sends nothing: the button is on its way already, or its one use is gone.
  public mutating func begin(_ id: String) -> Bool {
    guard isPressable(id) else { return false }
    phases[id] = .sending
    return true
  }

  /// A failure keeps the notification open, also after an accepted mute: the person has to see it.
  public mutating func finish(_ button: ButtonRecord, outcome: ActionOutcome) {
    let phase = AlarmButtons.phase(for: outcome)
    phases[button.identifier] = phase
    if phase != .sent { ended = false } else if Self.ends(button.action) { ended = true }
    // One nobody answered may never have arrived, and the hub runs it once all the same.
    if button.action.type == .rule, phase != .unanswered, !AlarmButtons.neverLeft(outcome) { spent.insert(button.identifier) }
  }

  /// Accepted, it leaves nothing to show: a mute, and the hub's own "Delete".
  static func ends(_ action: ActionModel) -> Bool { MuteGroup.isDuration(action) || (action.typed && action.type == .delete) }

  /// What the closed "Mute" shows for the durations it hides, so a failure is not lost behind "Back".
  public func mutePhase(of buttons: [ButtonRecord]) -> Phase {
    let hidden = buttons.filter { MuteGroup.isDuration($0.action) }.map { phase(of: $0.identifier) }
    return hidden.contains(.sending) ? .sending : hidden.first { $0 != .idle && $0 != .sent } ?? .idle
  }

  /// Whether the notification closes now: a mute was accepted, no other action is still running (its failure would go unseen),
  /// and the person is not in the live view or answering a confirmation over it.
  public func closes(liveUp: Bool, confirming: Bool) -> Bool {
    ended && !phases.values.contains(.sending) && !liveUp && !confirming
  }

  /// Each button by its own way: a rule's with the watch's credential, any other by `run`.
  public static func sender(
    rule: @escaping WatchAlarm.Send, other: @escaping WatchAlarm.Send
  ) -> WatchAlarm.Send {
    { button in button.action.type == .rule ? await rule(button) : await other(button) }
  }

  /// The one way a button that is no rule's runs on the watch: the notification's own capability, no stored credential.
  /// `delivered` is the system's id of a notification still in the watch's list: an accepted mute takes it off, as the
  /// system's own button did. The page passes none, the tap that opened it already took it off.
  public static func run(
    _ button: ButtonRecord, userInfo: [AnyHashable: Any], http: HTTPSending, delivered: String? = nil,
    removeDelivered: ([String]) -> Void = { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: $0) }
  ) async -> ActionOutcome {
    let outcome = await ActionExecutor(intents: nil, http: http, credentials: nil).execute(
      button.action, notificationId: ActionExecutor.notificationId(userInfo), tapURL: nil,
      pushAction: PushActionAccess(userInfo: userInfo))
    if let delivered, outcome == .completed, ends(button.action) { removeDelivered([delivered]) }
    return outcome
  }
}

/// Which system buttons stay under the long look, and which its body draws (planning#1557, #1635): every one the watch can
/// run. What it cannot stays in the system's list, so none is ever lost.
/// The system's list is set once per delivery and never depends on what the person opens.
public struct WatchLongLookButtons: Equatable {
  public let request: String
  /// The system's own list for this notification.
  public let all: [String]
  /// What is left to the system.
  public let shown: [String]
  /// The mute durations the body draws; empty leaves them to the system, as plain buttons.
  public let durations: [ButtonRecord]
  /// The other buttons the body draws, the alarm's excluded; none on a missed notification.
  public let actions: [ButtonRecord]
  /// The alarm's own buttons, drawn in the body as they were at the delivery; nil leaves them all to the system.
  public let alarm: AlarmButtons?
  /// The rule's buttons the watch can send, as they were at the delivery.
  let rules: [ButtonRecord]
  /// The delivery they belong to: the same request can come back with another one.
  let delivery: String?
  /// The notification's own buttons, codes included: with others the body draws again.
  let records: [ButtonRecord]
  /// This notification as it is on screen.
  public var key: String { "\(request) \(delivery ?? "")" }
  /// What the body's grid holds.
  public var body: [ButtonRecord] { actions + durations }

  /// `given` is the list as the controller finds it: on a second delivery of the same notification that can be the list it set
  /// itself, and then the first one is kept, or the buttons removed from it would be lost. `alarm` and `rules` are asked once per
  /// delivery: what the body drew the first time it keeps, so a button is always in one place and only there. The same
  /// delivery with other buttons or codes is drawn anew: the old codes are not this notification's.
  public static func plan(
    given: [String], previous: WatchLongLookButtons?, request: String, userInfo: [AnyHashable: Any], missed: Bool,
    alarm: () -> AlarmButtons? = { nil }, rules: () -> [ButtonRecord] = { [] }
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
    let same = previous.flatMap { $0.request == request && $0.delivery == delivery && $0.records == records ? $0 : nil }
    let alarm = same?.alarm ?? alarm()
    let rules = same?.rules ?? rules()
    // The system is what asks for the unlock of a button that is no rule's.
    let actions = WatchNotificationOpen.split(
      records, missed: missed, hasAccess: MuteGroup.canBeSentByWatch(userInfo: userInfo), drawn: alarm?.inside ?? [],
      rules: Set(rules.map(\.identifier)), proves: false
    ).run.filter { !MuteGroup.isDuration($0.action) }
    var removed = WatchLongLook.droppedActionIdentifiers(userInfo: userInfo, missed: missed).union(durations.map(\.identifier))
      .union(actions.map(\.identifier)).union(alarm?.inside ?? [])
    // The system's one "Mute" stays only for durations that are nowhere else: its tap opens the page, which has them.
    let own = records.filter { MuteGroup.isDuration($0.action) }.map(\.identifier)
    if !durations.isEmpty || own.allSatisfy(all.contains) { removed.insert(MuteGroup.openId) }
    return WatchLongLookButtons(request: request, all: all, shown: all.filter { !removed.contains($0) }, durations: durations, actions: actions,
      alarm: alarm, rules: rules, delivery: delivery, records: records)
  }

  /// Whether the controller, used again, now shows another notification: its text, media and buttons all start over together.
  public func replaces(_ previous: WatchLongLookButtons?) -> Bool {
    previous.map { $0.key != key || $0.records != records } ?? false
  }

  /// Only what the watch can send itself: the push must carry the hub's address, its capability and the delivery. A missed one
  /// keeps them: the hub takes a mute for an hour at least, and one it refuses shows as failed. One that asks for an unlock stays with the system, which is what enforces it.
  /// Read from the notification and not from the system's list, which may hold one "Mute" in their place.
  private static func bodyDurations(userInfo: [AnyHashable: Any]) -> [ButtonRecord] {
    guard MuteGroup.canBeSentByWatch(userInfo: userInfo) else { return [] }
    return ButtonRecord.decode(userInfo: userInfo).filter { MuteGroup.isDuration($0.action) && !$0.action.authenticationRequired }
  }
}

/// The system's list of buttons under the long look, as its controller keeps it between deliveries. A category without buttons
/// (planning#1666) gives none: the list is then the notification's own, and the watch puts in it what its body does not draw.
public struct WatchSystemList {
  /// The actions `buttons` was planned on.
  private var actions: [UNNotificationAction] = []
  public private(set) var buttons: WatchLongLookButtons?

  public init() {}

  /// `found` is the list as the controller finds it; `buttonless` is a category that never has buttons. There, and wherever the
  /// list is empty, the buttons are read from the notification at every delivery: what is found is at most what was set
  /// before. The answer is what to set, nil when the list is right as it is.
  public mutating func received(
    found: [UNNotificationAction], buttonless: Bool, userInfo: [AnyHashable: Any],
    plan: (_ given: [String], _ previous: WatchLongLookButtons?) -> WatchLongLookButtons
  ) -> (buttons: WatchLongLookButtons, set: [UNNotificationAction]?) {
    let isOwn = buttonless || found.isEmpty
    let given = isOwn ? MuteGroup.categoryActions(for: ButtonRecord.decode(userInfo: userInfo), grouped: false) : found
    let ids = given.map(\.identifier)
    let next = plan(ids, buttons)
    if isOwn || next.all == ids { actions = given }
    buttons = next
    let left = actions.filter { next.shown.contains($0.identifier) }
    // The same identifiers can stand for other titles, so a list of our own is set again even when they match.
    let isRight = isOwn ? left.isEmpty && found.isEmpty : next.shown == ids
    return (next, isRight ? nil : left)
  }
}
