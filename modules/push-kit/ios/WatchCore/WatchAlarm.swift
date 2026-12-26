import Combine
import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The alarm's own buttons on the watch (planning#1550), in the long look and on the notification's page. What each button is,
// where it stands after a tap and every word are the phone's (`AlarmButtons`, `AlarmText`); here is only what the wrist adds:
// which buttons the body takes from the system's list, the confirmation, and the proof that the watch is unlocked.

extension AlarmButtons {
  /// The alarm buttons the body draws, or nil. `hub` is the paired hub at the very address the push names: a one-use code goes
  /// to that hub or nowhere, so with none every button stays with the system, whose tap goes to the phone.
  /// `unlocked`: whether a button that requires an unlocked device may be drawn at all.
  public static func onWatch(userInfo: [AnyHashable: Any], hub: String?, unlocked: () -> Bool) -> AlarmButtons? {
    guard hub != nil, let delivery = ActionExecutor.notificationId(userInfo), HubRoute.isDeliveryRef(delivery) else { return nil }
    return AlarmButtons(
      ButtonRecord.decode(userInfo: userInfo).filter { $0.action.ruleCode.map(HubRoute.isUsableCode) ?? false }, unlocked: unlocked)
  }

  /// The order on the watch. An armed alarm has a Disarm: the modes come first, then Disarm and the rest. One that did not
  /// arm has none: first what solves it, then the other modes.
  public var watchOrder: (first: [ButtonRecord], last: [ButtonRecord]) {
    let disarms = rows.filter { $0.action.alarm?.role == .disarm }
    let others = rows.filter { $0.action.alarm?.role != .disarm }
    return disarms.isEmpty ? (others, []) : ([], disarms + others)
  }
}

/// The alarm buttons of one notification on screen: the confirmation, the proof of the unlock and the send.
@MainActor
public final class WatchAlarm: ObservableObject {
  /// Asks the system whether the wearer is authenticated now; it may ask for the passcode.
  public typealias Prove = () async -> Bool
  public typealias Send = (ButtonRecord) async -> ActionOutcome

  @Published public private(set) var buttons: AlarmButtons?
  /// The button that waits for its confirmation.
  @Published public private(set) var confirming: ButtonRecord?
  /// The button the lock stopped: nothing was sent, and it can be pressed again.
  @Published public private(set) var stoppedByLock: String?
  @Published private var proving = false
  /// The notification is past its lifetime: where the alarm stood then is not where it stands now.
  public private(set) var missed = false

  private let prove: Prove
  private var send: Send?
  private var shown: String?
  /// Changes with the notification: an answer for the one before touches nothing.
  private var turn = 0

  public init(prove: @escaping Prove) { self.prove = prove }

  /// A confirmation, a proof or a command is under way: the notification does not close by itself.
  public var isBusy: Bool {
    confirming != nil || proving || (buttons.map { shown in shown.inside.contains { shown.phase(of: $0) == .sending } } ?? false)
  }

  public func isPressable(_ id: String) -> Bool { !proving && buttons?.isPressable(id) == true }

  /// `key` names the notification as it is on screen: the same one delivered again keeps what became of a tap.
  public func load(_ buttons: AlarmButtons?, key: String, missed: Bool, send: @escaping Send) {
    self.missed = missed
    guard key != shown || self.buttons?.inside != buttons?.inside else { return }
    turn += 1
    (shown, self.send, self.buttons) = (key, send, buttons)
    (confirming, stoppedByLock, proving) = (nil, nil, false)
  }

  /// A button that requires an unlocked device is confirmed first; any other acts now.
  public func tap(_ id: String) {
    guard confirming == nil, isPressable(id), let record = buttons?.record(id) else { return }
    if record.action.authenticationRequired { confirming = record } else { run(record, unlocked: false) }
  }

  public func cancel() { confirming = nil }

  /// The confirmed button: sent only on a proof made now, whatever was proven when it was drawn.
  public func confirm() {
    guard let record = confirming else { return }
    (confirming, proving) = (nil, true)
    let turn = turn
    Task { [weak self, prove] in
      let unlocked = await prove()
      guard let self, turn == self.turn else { return }
      self.proving = false
      if unlocked { self.run(record, unlocked: true) } else { self.stoppedByLock = record.identifier }
    }
  }

  private func run(_ record: ButtonRecord, unlocked: Bool) {
    // `begin` would hand the button to the system's list, which cannot take one back after the delivery.
    guard unlocked || !record.action.authenticationRequired, let send, var next = buttons else { return }
    guard next.begin(record.identifier, unlocked: { unlocked }) == .send else { return }
    (stoppedByLock, buttons) = (nil, next)
    let turn = turn
    Task { [weak self] in
      let outcome = await send(record)
      guard let self, turn == self.turn else { return }
      self.buttons?.finish(record.identifier, outcome: outcome)
    }
  }
}

/// A rule button's one POST from the watch, with the watch's own credential.
public enum WatchRuleAction {
  /// Its 401 speaks of this call alone, so it never ends the pairing.
  public static let plane = WatchBearerPlane.controls

  /// What the hub client came back with, in the words of the phone's executor. `sent`: the request may have reached the hub.
  public static func outcome(_ reply: WatchReview.Reply, sent: Bool) -> ActionOutcome {
    switch reply {
    case .response(let status, let body): return ActionExecutor.ruleOutcome(status: status, body: body)
    case .unpaired: return .failed(ActionExecutor.noCredentialsReason)
    case .unreachable, .oversize: return .failed(sent ? "network" : ActionExecutor.notSentReason)
    }
  }
}

/// The words the wrist adds to the phone's.
public enum WatchAlarmText {
  public struct Confirmation: Equatable {
    public let question: String
    public let state: String?
    public let action: String
    public let cancel: String
  }

  /// `current` is nil when where the alarm stands is not known, or no longer.
  public static func confirmation(
    of record: ButtonRecord, current: AlarmButtons.Current?, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> Confirmation {
    func text(_ key: String, _ values: [String: String] = [:]) -> String {
      NativeText.text("alarm.\(key)", values, preferredLanguages: preferredLanguages)
    }
    let label = AlarmText.label(of: record, preferredLanguages: preferredLanguages)
    let question: String
    switch record.action.alarm?.role {
    case .disarm: question = text("confirm.disarm")
    case .arm: question = text("confirm.arm", ["mode": label.title])
    default: question = [label.title, label.detail].compactMap { $0 }.joined(separator: " ") + "?"
    }
    let state: String? = current.map { current in
      guard case .mode = current else { return text("disarmedNow") }
      return text("armedNow", ["mode": AlarmText.label(of: current, preferredLanguages: preferredLanguages).title])
    }
    return Confirmation(
      question: question, state: state, action: label.title,
      cancel: NativeText.text("watch.tiles.cancel", preferredLanguages: preferredLanguages))
  }

  public static func otherModes(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("alarm.otherModes", preferredLanguages: preferredLanguages)
  }

  public static func locked(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("alarm.watchLocked", preferredLanguages: preferredLanguages)
  }

  /// The one word on the button itself while and after it is sent; the whole sentence is the phone's `AlarmText.status`.
  public static func short(_ phase: AlarmButtons.Phase, preferredLanguages: [String] = Locale.preferredLanguages) -> String? {
    switch phase {
    case .sending: return NativeText.text("alarm.sending", preferredLanguages: preferredLanguages)
    case .sent: return NativeText.text("alarm.sentShort", preferredLanguages: preferredLanguages)
    case .idle, .unanswered, .failed: return nil
    }
  }

  /// The catalog key of a button, by what it does.
  public static func glyph(of record: ButtonRecord) -> String {
    let mark = record.action.alarm
    switch mark?.role {
    case .disarm: return glyph(of: .disarmed)
    case .bypassInput: return mark?.camera == true ? "video-off" : "eye-off"
    default: return glyph(ofMode: mark?.mode)
    }
  }

  public static func glyph(of current: AlarmButtons.Current) -> String {
    switch current {
    case .disarmed: return "shield-off"
    case .mode(let mode): return glyph(ofMode: mode)
    }
  }

  private static func glyph(ofMode mode: String?) -> String {
    switch mode {
    case "home": return "house"
    case "away": return "log-out"
    case "night": return "moon"
    case "vacation": return "sun"
    default: return "shield"
    }
  }
}
