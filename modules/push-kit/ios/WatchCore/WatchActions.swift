import Combine
import CoreText
import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The buttons of a notification that its body draws in two columns (planning#1635), in the long look and on the notification's
// page: which rule buttons the watch may send, when one is confirmed, what became of a tap, and which share a row.

extension WatchNotificationOpen {
  /// The rule's buttons the watch sends itself, the alarm's own excluded (`AlarmButtons.onWatch` has those). `hub` is the paired
  /// hub the push names: a one-use code goes there or nowhere. One that requires an unlocked device only when `unlocked`, which
  /// is not asked when none does.
  public static func rules(userInfo: [AnyHashable: Any], hub: String?, unlocked: () -> Bool) -> [ButtonRecord] {
    guard hub != nil, let delivery = ActionExecutor.notificationId(userInfo), HubRoute.isDeliveryRef(delivery) else { return [] }
    let own = ButtonRecord.decode(userInfo: userInfo).filter {
      $0.action.type == .rule && !$0.isAlarm && $0.action.title != nil && ($0.action.ruleCode.map(HubRoute.isUsableCode) ?? false)
    }
    let open = own.contains { $0.action.authenticationRequired } && unlocked()
    return own.filter { !$0.action.authenticationRequired || open }
  }

  /// Asked about first: every button a person defined, because nothing says which of them moves a door, a gate or a lock. Only
  /// one whose icon says that it does no such thing goes at one tap. No icon, or one this build does not know, says nothing: an
  /// automation's button has none, nor has any in a notification that an older phone build prepared. What the sender marked
  /// destructive or locked is asked about whatever its icon and type.
  public static func isConfirmed(_ action: ActionModel) -> Bool {
    if action.destructive || action.authenticationRequired { return true }
    // A link of its own (`backgroundCall`) says as little of what it does as a rule's code.
    guard action.type == .rule || action.type == .backgroundCall else { return false }
    return !(action.icon.map(harmlessIcons.contains) ?? false)
  }

  /// Of the hub's button icon vocabulary, those of a button that moves, locks and arms nothing.
  static let harmlessIcons: Set<String> = ["acknowledge", "dismiss", "silence", "snooze", "view", "play", "camera", "light"]

  /// The catalog key of a button: its own icon, else what it does.
  public static func glyph(of action: ActionModel) -> String {
    if !action.typed, let icon = action.icon, let key = ruleGlyphs[icon] { return key }
    return action.type == .rule ? "pointer" : actionGlyph(for: action.type)
  }

  /// One per value of the hub's button icon vocabulary, as `ActionIcons.ruleSymbols` on the phone.
  static let ruleGlyphs: [String: String] = [
    "acknowledge": "check", "dismiss": "x", "silence": "bell-off", "snooze": "moon", "view": "eye", "play": "play",
    "open": "door-open", "close": "door-closed", "lock": "lock", "unlock": "lock-open", "arm": "shield", "arm-home": "house",
    "arm-away": "log-out", "arm-night": "moon", "disarm": "shield-off", "light": "lightbulb", "alert": "triangle-alert",
    "camera": "video",
  ]
}

/// The buttons of one notification on screen: the open mute, the confirmation, the proof of the unlock and the send. A send
/// ends whether or not the notification is still on screen.
@MainActor
public final class WatchActions: ObservableObject {
  @Published public private(set) var buttons: [ButtonRecord] = []
  /// Buttons of the notification that only the phone can run; the page says so in one line.
  @Published public private(set) var leftToPhone = 0
  @Published public private(set) var runs = WatchNotificationRuns()
  /// The button that waits for its confirmation.
  @Published public private(set) var confirming: ButtonRecord?
  /// The button the lock stopped: nothing was sent, and it can be pressed again.
  @Published public private(set) var stoppedByLock: String?
  /// The mute durations are shown in the place of "Mute".
  @Published public private(set) var isChoosingMute = false
  @Published private var proving = false

  private let prove: WatchAlarm.Prove
  private let announce: (String) -> Void
  private var send: WatchAlarm.Send?
  private var shown: String?
  /// Changes with the notification: an answer for the one before touches nothing.
  private var turn = 0

  public init(prove: @escaping WatchAlarm.Prove, announce: @escaping (String) -> Void) {
    self.prove = prove
    self.announce = announce
  }

  public var isAsking: Bool { confirming != nil || proving }

  public func isPressable(_ id: String) -> Bool { !proving && runs.isPressable(id) }

  /// Whether the notification closes now (`WatchNotificationRuns.closes`). `held`: something else on it is under way.
  public func closes(held: Bool) -> Bool { runs.closes(liveUp: held, confirming: isAsking) }

  /// `key` names the notification: the same one delivered again keeps what is open and what became of a tap, unless one of its
  /// buttons changed.
  public func load(_ buttons: [ButtonRecord], leftToPhone: Int = 0, key: String, send: @escaping WatchAlarm.Send) {
    let changed = buttons.contains { new in self.buttons.contains { $0.identifier == new.identifier && $0 != new } }
    if key != shown || changed {
      turn += 1
      (shown, runs) = (key, WatchNotificationRuns())
      (confirming, stoppedByLock, proving, isChoosingMute) = (nil, nil, false, false)
    }
    (self.buttons, self.leftToPhone, self.send) = (buttons, leftToPhone, send)
    if let asked = confirming, !buttons.contains(asked) { confirming = nil }
  }

  public func showMuteDurations(_ shown: Bool) { isChoosingMute = shown }

  public func tap(_ id: String) {
    guard confirming == nil, isPressable(id), let button = buttons.first(where: { $0.identifier == id }) else { return }
    if WatchNotificationOpen.isConfirmed(button.action) { confirming = button } else { run(button) }
  }

  public func cancel() { confirming = nil }

  /// The confirmed button; one that requires an unlocked device only on a proof made now, whatever was proven when it was drawn.
  public func confirm() {
    guard let button = confirming else { return }
    confirming = nil
    guard button.action.authenticationRequired else { return run(button) }
    proving = true
    let turn = turn
    Task { [weak self, prove] in
      let proof = await prove()
      guard let self, turn == self.turn else { return }
      self.proving = false
      switch proof {
      case .proven: self.run(button)
      case .cancelled: break
      case .locked:
        self.stoppedByLock = button.identifier
        self.announce(WatchAlarmText.locked())
      }
    }
  }

  private func run(_ button: ButtonRecord) {
    guard let send, runs.begin(button.identifier) else { return }
    stoppedByLock = nil
    announceStatus(of: button)
    let turn = turn
    Task { [weak self] in
      let outcome = await send(button)
      guard let self, turn == self.turn else { return }
      self.runs.finish(button, outcome: outcome)
      self.announceStatus(of: button)
    }
  }

  private func announceStatus(of button: ButtonRecord) {
    let phase = runs.phase(of: button.identifier)
    if let text = WatchAlarmText.short(phase) ?? WatchActionText.reason(of: button, phase: phase) { announce(text) }
  }
}

/// What a button says of itself beyond its name.
public enum WatchActionText {
  /// Why a tap did not do it, or that nobody answered; nil in every other phase.
  public static func reason(
    of button: ButtonRecord, phase: WatchNotificationRuns.Phase, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String? {
    guard WatchAlarmText.short(phase, preferredLanguages: preferredLanguages) == nil else { return nil }
    // The phone's sentence sends the person to the alarm, which this button has nothing to do with.
    if phase == .failed(.used) { return WatchText.text(.actionUsed, preferredLanguages: preferredLanguages) }
    return AlarmText.status(of: button, phase: phase, preferredLanguages: preferredLanguages)
  }
}

/// Which buttons stand where: the notification's actions, then the mute and the review, two to a row where they fit.
public enum WatchActionGrid {
  public enum Item: Equatable, Identifiable {
    case button(ButtonRecord)
    /// "Mute", in the place of two durations or more.
    case mute
    /// Out of the durations.
    case back
    case review

    public var id: String {
      switch self {
      case .button(let button): return button.identifier
      case .mute: return MuteGroup.openId
      case .back: return MuteGroup.backId
      case .review: return "review"
      }
    }
  }

  public static func actions(_ buttons: [ButtonRecord]) -> [Item] {
    buttons.filter { !MuteGroup.isDuration($0.action) }.map(Item.button)
  }

  /// Choosing a duration, they and "Back" take the place of "Mute" and "Review".
  public static func second(_ buttons: [ButtonRecord], choosing: Bool, review: Bool) -> [Item] {
    let durations = buttons.filter { MuteGroup.isDuration($0.action) }
    let mute: [Item] = MuteGroup.entries(for: durations, choosing: choosing).map { entry in
      switch entry {
      case .button(let button): return .button(button)
      case .open: return .mute
      case .back: return .back
      }
    }
    return mute + (review && !mute.contains(.back) ? [.review] : [])
  }

  /// The rule's first button is the one in the accent; a button of the service (postpone, delete) or a destructive one never is.
  public static func accented(_ buttons: [ButtonRecord]) -> String? {
    guard let first = buttons.first(where: { !$0.action.typed }), !first.action.destructive else { return nil }
    return first.identifier
  }

  /// Two neighbours share a row when both names fit half of it; any other takes a whole one. The order never changes.
  public static func rows<Element>(_ items: [Element], paired: Bool, fitsHalf: (Element) -> Bool) -> [[Element]] {
    var rows: [[Element]] = []
    var index = 0
    while index < items.count {
      let pair = paired && index + 1 < items.count && fitsHalf(items[index]) && fitsHalf(items[index + 1])
      rows.append(Array(items[index..<(index + (pair ? 2 : 1))]))
      index += pair ? 2 : 1
    }
    return rows
  }

  /// Whether `title` stands in `width` on at most `lines` lines without a word being broken.
  public static func fits(_ title: String, width: CGFloat, font: CTFont, lines: Int = 2) -> Bool {
    func text(_ value: String) -> NSAttributedString {
      NSAttributedString(string: value, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font])
    }
    let words = title.split(whereSeparator: \.isWhitespace)
    let widest = words.map { CTLineGetTypographicBounds(CTLineCreateWithAttributedString(text(String($0))), nil, nil, nil) }.max() ?? 0
    guard widest <= Double(width) else { return false }
    let typesetter = CTTypesetterCreateWithAttributedString(text(title))
    let length = (title as NSString).length
    var (start, used) = (0, 0)
    while start < length, used <= lines {
      let count = CTTypesetterSuggestLineBreak(typesetter, start, Double(width))
      guard count > 0 else { return false }
      start += count
      used += 1
    }
    return used <= lines
  }
}
