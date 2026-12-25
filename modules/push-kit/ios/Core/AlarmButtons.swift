import Foundation

// The alarm's own buttons, drawn inside the expanded notification (planning#1550): which buttons they are, where each one is
// after a tap, and their words. Pure; `AlarmButtonsView` draws it and `AlarmPanel` runs the tap.

/// The `alarm` object of a rule button: what the button does to the alarm, in the names of the hub's grant. The hub writes
/// it; nothing is guessed from a title or an icon, which any rule's button can carry.
public struct AlarmMark: Equatable {
  public enum Role: String { case arm, disarm, armAnyway = "arm-anyway", bypassInput = "bypass-input" }

  public let role: Role
  /// The mode an `arm` asks for (`home`, `away`, ...).
  public let mode: String?
  /// The name of the device a `bypass-input` leaves out, and whether it is a camera.
  public let device: String?
  public let camera: Bool

  public init(role: Role, mode: String? = nil, device: String? = nil, camera: Bool = false) {
    self.role = role
    self.mode = mode
    self.device = device
    self.camera = camera
  }

  /// Nil for anything this build cannot read: the button is then the system's, as every button without a marker.
  public init?(raw: Any?) {
    guard let object = raw as? [String: Any], let role = (object["do"] as? String).flatMap(Role.init(rawValue:)) else { return nil }
    func text(_ name: String) -> String? {
      let value = (object[name] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
      return value?.isEmpty == false ? value : nil
    }
    self.init(role: role, mode: text("mode"), device: text("device"), camera: (object["camera"] as? Bool) ?? false)
  }

  /// The same object, for `userInfo`.
  var value: [String: Any] {
    var value: [String: Any] = ["do": role.rawValue]
    if let mode { value["mode"] = mode }
    if let device { value["device"] = device }
    if camera { value["camera"] = true }
    return value
  }
}

extension ButtonRecord {
  /// A button the notification can draw itself.
  public var isAlarm: Bool { action.type == .rule && action.alarm != nil && action.title != nil }
}

/// The alarm buttons drawn in the notification on screen and what became of a tap on each. A button is either here or in the
/// system's list (`inside`), never in both and never in neither.
public struct AlarmButtons: Equatable {
  public enum Failure: Equatable, CaseIterable {
    case refused, used, expired, notAllowed, hubFailed
    /// The command never left the phone.
    case notSent
  }

  public enum Phase: Equatable {
    case idle, sending
    /// The hub took the command. What the alarm did with it is in the hub's next notification, not here.
    case sent
    /// Nobody answered: the command may have arrived.
    case unanswered
    case failed(Failure)
  }

  /// What a tap comes to.
  public enum Start: Equatable {
    /// The caller sends the button now.
    case send
    /// The phone was locked meanwhile: nothing is sent and the button went back to the system's list.
    case movedToMenu
    case nothing
  }

  private var records: [ButtonRecord]
  private var phases: [String: Phase] = [:]
  /// Buttons the hub answered. It spends the grant before it runs, so sending one again can only be refused: it is not
  /// offered again. One nobody answered is not here: it may never have arrived, and the hub runs each code once.
  private var spent: Set<String> = []
  private var lastTapped: String?
  /// Buttons left for the system's list at a tap, because the phone was locked. The notification says so.
  public private(set) var movedToMenu = false

  /// Nil when no alarm button can be drawn inside. A button that requires an unlocked phone is drawn only on a phone proven
  /// unlocked now: on any other it stays in the system's list, which asks for the unlock itself.
  public init?(_ records: [ButtonRecord], unlocked: () -> Bool) {
    let alarm = records.filter(\.isAlarm)
    let open = alarm.contains { $0.action.authenticationRequired } && unlocked()
    self.records = alarm.filter { !$0.action.authenticationRequired || open }
    if self.records.isEmpty { return nil }
  }

  /// The identifiers drawn inside: these, and no others, leave the system's list.
  public var inside: Set<String> { Set(records.map(\.identifier)) }
  /// One per mode, side by side.
  public var arms: [ButtonRecord] { records.filter { $0.action.alarm?.role == .arm } }
  /// The others, full width.
  public var rows: [ButtonRecord] { records.filter { $0.action.alarm?.role != .arm } }
  /// The mode whose outcome is written under the modes.
  public var tappedArm: ButtonRecord? { arms.first { $0.identifier == lastTapped && phase(of: $0.identifier) != .idle } }

  public func record(_ id: String) -> ButtonRecord? { records.first { $0.identifier == id } }

  public func phase(of id: String) -> Phase { phases[id] ?? .idle }

  /// Whether a tap on this button sends something. Nothing does while a command is on its way or once the alarm was armed or
  /// disarmed from here; leaving a device out does neither, so the alarm can still be disarmed after it.
  public func isPressable(_ id: String) -> Bool {
    guard record(id) != nil, !spent.contains(id), !phases.values.contains(.sending) else { return false }
    return !records.contains { phase(of: $0.identifier) == .sent && $0.action.alarm?.role != .bypassInput }
  }

  /// Not pressable, and not the button that says why.
  public func isDimmed(_ id: String) -> Bool { !isPressable(id) && phase(of: id) == .idle }

  /// `unlocked` is asked only for a button that requires it, as the system does for its own list.
  public mutating func begin(_ id: String, unlocked: () -> Bool) -> Start {
    guard isPressable(id), let record = record(id) else { return .nothing }
    phases = phases.filter { spent.contains($0.key) || $0.value == .unanswered }
    if record.action.authenticationRequired, !unlocked() {
      // Every button the lock stops goes with it; one the hub answered stays, to say what became of it.
      records.removeAll { $0.action.authenticationRequired && !spent.contains($0.identifier) }
      movedToMenu = true
      return .movedToMenu
    }
    movedToMenu = false
    lastTapped = id
    phases[id] = .sending
    return .send
  }

  public mutating func finish(_ id: String, outcome: ActionOutcome) {
    let phase = Self.phase(for: outcome)
    phases[id] = phase
    if !Self.neverLeft(outcome), phase != .unanswered { spent.insert(id) }
  }

  /// Outcomes that prove the hub was not asked. `openApp` is not an answer to a rule button: the executor found another
  /// button's open under the same identifiers and ran nothing.
  static func neverLeft(_ outcome: ActionOutcome) -> Bool {
    switch outcome {
    case .openApp, .ignored, .failed(ActionExecutor.notSentReason), .failed("no-credentials"): return true
    case .completed, .failed: return false
    }
  }

  /// What the executor's outcome (`ActionOutcome`, whose reasons are `HubRefusal.logReason`) means to a person. Only the
  /// hub's 200 is `sent`.
  static func phase(for outcome: ActionOutcome) -> Phase {
    switch outcome {
    case .completed: return .sent
    case .failed("no-credentials"): return .failed(.notAllowed)
    case .openApp, .ignored, .failed(ActionExecutor.notSentReason): return .failed(.notSent)
    case .failed("network"): return .unanswered
    case .failed("gone"): return .failed(.expired)
    case .failed(let reason):
      if reason.hasPrefix("credential-") { return .failed(.notAllowed) }
      if reason.hasSuffix("-already-used") { return .failed(.used) }
      if ["-refused", "-no-access", "-not-owner"].contains(where: reason.hasSuffix) { return .failed(.refused) }
      // A bare gateway status is the way to the hub speaking, not the hub.
      if let status = Int(reason.dropFirst("http-".count)), [502, 503, 504].contains(status) || (520...524).contains(status) {
        return .unanswered
      }
      return .failed(.hubFailed)
    }
  }
}

/// The words and symbols of the alarm buttons.
public enum AlarmText {
  public struct Label: Equatable {
    public let title: String
    public let detail: String?
  }

  public static let modes: Set<String> = ["home", "away", "night", "vacation", "custom_bypass"]

  private static func text(_ key: String, _ values: [String: String] = [:], _ languages: [String]) -> String {
    NativeText.text("alarm.\(key)", values, preferredLanguages: languages)
  }

  /// The heading over the modes.
  public static func arm(preferredLanguages: [String] = Locale.preferredLanguages) -> String { text("arm", [:], preferredLanguages) }

  /// Why a button left the notification for the system's list.
  public static func movedToMenu(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    text("movedToMenu", [:], preferredLanguages)
  }

  /// A mode is one word and a device is named; whatever the hub left out, or this build does not know, is the button's title.
  public static func label(of record: ButtonRecord, preferredLanguages: [String] = Locale.preferredLanguages) -> Label {
    let mark = record.action.alarm
    if mark?.role == .arm, let mode = mark?.mode, modes.contains(mode) {
      return Label(title: text("mode.\(mode)", [:], preferredLanguages), detail: nil)
    }
    if mark?.role == .bypassInput, let device = mark?.device {
      return Label(title: text("exclude", ["device": device], preferredLanguages), detail: text("untilDisarmed", [:], preferredLanguages))
    }
    return Label(title: record.action.title ?? "", detail: nil)
  }

  public static func symbol(of record: ButtonRecord) -> String {
    let mark = record.action.alarm
    switch mark?.role {
    case .disarm: return ActionIcons.ruleSymbols["disarm"] ?? ActionIcons.defaultSymbol
    case .bypassInput: return mark?.camera == true ? "video.slash" : "eye.slash"
    default: return mark?.mode.flatMap { ActionIcons.ruleSymbols["arm-\($0)"] } ?? ActionIcons.ruleSymbols["arm"] ?? ActionIcons.defaultSymbol
    }
  }

  /// What became of the tap; nil before one.
  public static func status(
    of record: ButtonRecord, phase: AlarmButtons.Phase, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String? {
    switch phase {
    case .idle: return nil
    case .sending: return text("sending", [:], preferredLanguages)
    case .unanswered: return text("unanswered", [:], preferredLanguages)
    case .failed(let failure): return text("failed.\(failure)", [:], preferredLanguages)
    case .sent:
      switch record.action.alarm?.role {
      case .disarm: return text("sent.disarm", [:], preferredLanguages)
      case .bypassInput: return text("sent.exclude", [:], preferredLanguages)
      case .arm: return text("sent.arm", ["mode": label(of: record, preferredLanguages: preferredLanguages).title], preferredLanguages)
      default: return text("sent.armAnyway", [:], preferredLanguages)
      }
    }
  }
}
