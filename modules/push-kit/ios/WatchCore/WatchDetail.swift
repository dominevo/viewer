import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of a device's detail page (planning#1342): what `deviceTiles.getDetail` answers (the tile, the facts
/// and badges, the rows with their controls), the two requests the page sends (`getDetail`, `runControl`), the state of
/// the page across answers, and the phases of every control. No network, no UI, no clock.
///
/// Every decoder is tolerant: a control of a kind this build does not know is dropped (its row stays), and a row,
/// fact or badge missing what it cannot be drawn without is dropped, never a half-drawn card.

// MARK: Model

public struct WatchDetailPill: Equatable {
  public let icon: String?
  public let text: String
  public let tone: WatchTileTone
}

public struct WatchDetailFact: Equatable, Identifiable {
  public let id: String
  public let icon: String?
  public let text: String
  public let tone: WatchTileTone
}

public struct WatchDetailBadge: Equatable, Identifiable {
  public let id: String
  public let icon: String
  public let tone: WatchTileTone
  /// Percent for a battery, link quality for a link; nil is "not reported", never zero.
  public let value: Double?
  public let label: String
}

/// One control of a row, the hub's `DetailControl`. A nil value is "not reported".
public enum WatchDetailControl: Equatable, Identifiable {
  case action(id: String, label: String, icon: String, primary: Bool, confirm: WatchTileConfirm?)
  case toggle(id: String, label: String, on: Bool?)
  case slider(id: String, label: String, value: Double?, min: Double, max: Double, step: Double, unit: String)
  case picker(id: String, label: String, current: String?, options: [WatchTileModeOption])
  case number(id: String, label: String, value: Double?, step: Double?, unit: String)
  case text(id: String, label: String, value: String?)

  public var id: String {
    switch self {
    case .action(let id, _, _, _, _), .toggle(let id, _, _), .slider(let id, _, _, _, _, _, _), .picker(let id, _, _, _),
      .number(let id, _, _, _, _), .text(let id, _, _):
      return id
    }
  }

  public var label: String {
    switch self {
    case .action(_, let label, _, _, _), .toggle(_, let label, _), .slider(_, let label, _, _, _, _, _),
      .picker(_, let label, _, _), .number(_, let label, _, _, _), .text(_, let label, _):
      return label
    }
  }

  /// A toggle whose state was not reported: neither side is true, so the control offers both directions and highlights none
  /// (an unknown state is never drawn as off). False for every other control and for a toggle that reports its state.
  public var offersBothDirections: Bool {
    if case .toggle(_, _, nil) = self { return true }
    return false
  }

  /// The value the hub reported for a slider or a number; nil when none was (and for a control with no editor).
  public var editorStart: Double? {
    switch self {
    case .slider(_, _, let value, _, _, _, _), .number(_, _, let value, _, _): return value
    case .action, .toggle, .picker, .text: return nil
    }
  }

  /// Whether the row opens an editor. A slider always does (it has a range: with no value reported the editor starts with
  /// none chosen); a number has no range to pick from, so with no value it stays a plain row.
  public var opensEditor: Bool {
    switch self {
    case .slider: return true
    case .number(_, _, let value, _, _): return value != nil
    case .action, .toggle, .picker, .text: return false
    }
  }
}

public struct WatchDetailRow: Equatable, Identifiable {
  public let id: String
  public let icon: String
  public let label: String?
  public let status: String?
  public let pills: [WatchDetailPill]
  public let controls: [WatchDetailControl]
}

public struct WatchDetail: Equatable {
  public let tile: WatchTile
  public let facts: [WatchDetailFact]
  public let badges: [WatchDetailBadge]
  public let rows: [WatchDetailRow]

  /// There is nothing under the hero: the page says so rather than drawing a bare header.
  public var isEmpty: Bool { facts.isEmpty && badges.isEmpty && rows.isEmpty }

  /// The badges the page draws: the hub sends what a badge says (the battery) as a fact with the same id too, and the
  /// page draws both lists, so a badge a fact already says is left out.
  public var badgesToDraw: [WatchDetailBadge] {
    let said = Set(facts.map(\.id))
    return badges.filter { !said.contains($0.id) }
  }

  /// The id of the row that holds the first continuous control (a slider or a number) of the same kind as a secondary: that
  /// control's id ends in the kind's role (`climate.target`, `fan.speed`). A list scrolls to its rows only, never to a view
  /// inside one. nil when no control matches, so the page opens at the top.
  public func rowId(for kind: WatchSecondaryKind) -> String? {
    rows.first { row in
      row.controls.contains { control in
        switch control {
        case .slider, .number: return control.id.split(separator: ".").last.map(String.init) == kind.controlRole
        case .action, .toggle, .picker, .text: return false
        }
      }
    }?.id
  }
}

// MARK: Answers

public enum WatchDetailAnswer: Equatable {
  case detail(WatchDetail, revision: String?)
  case unchanged
  /// The hub answered "no such device for this credential" (a null detail): a known absence.
  case missing
  /// The credential may not read details (401/403) or the hub has no such capability (404).
  case unauthorized
  /// A failure to serve; never a verdict on the device.
  case unavailable
}

/// The value a control carries on the wire: a number (slider, number) or a string (picker, text, toggle's on/off).
public enum WatchControlValue: Equatable {
  case number(Double)
  case text(String)

  var json: Any {
    switch self {
    case .number(let value): return value
    case .text(let value): return value
    }
  }
}

/// One thing the person asked a control to do.
public struct WatchControlCommand: Equatable, Identifiable {
  public let controlId: String
  /// The control's own label: the confirm sheet names it.
  public let label: String
  public let value: WatchControlValue?
  /// What the hub's control says it asks before it runs; nil asks nothing of its own.
  public let confirm: WatchTileConfirm?

  public var id: String { controlId }

  public static func press(_ control: WatchDetailControl) -> WatchControlCommand? {
    guard case .action(let id, let label, _, _, let confirm) = control else { return nil }
    return WatchControlCommand(controlId: id, label: label, value: nil, confirm: confirm)
  }

  public static func toggle(_ control: WatchDetailControl, on: Bool) -> WatchControlCommand? {
    guard case .toggle(let id, let label, _) = control else { return nil }
    return WatchControlCommand(controlId: id, label: label, value: .text(on ? "on" : "off"), confirm: nil)
  }

  public static func number(_ control: WatchDetailControl, _ value: Double) -> WatchControlCommand? {
    switch control {
    case .slider(let id, let label, _, let min, let max, let step, _):
      return WatchControlCommand(
        controlId: id, label: label, value: .number(WatchControlMath.snap(value, min: min, max: max, step: step)), confirm: nil)
    case .number(let id, let label, _, _, _):
      return WatchControlCommand(controlId: id, label: label, value: .number(value), confirm: nil)
    default: return nil
    }
  }

  public static func choice(_ control: WatchDetailControl, _ value: String) -> WatchControlCommand? {
    switch control {
    case .picker(let id, let label, _, let options):
      guard options.contains(where: { $0.value == value }) else { return nil }
      return WatchControlCommand(controlId: id, label: label, value: .text(value), confirm: nil)
    case .text(let id, let label, _):
      return WatchControlCommand(controlId: id, label: label, value: .text(value), confirm: nil)
    default: return nil
    }
  }
}

public enum WatchControlMath {
  /// A value as the page writes it: whole numbers without a decimal, otherwise at most two; nil is "not reported" and
  /// reads as a dash, never as zero.
  public static func format(_ value: Double?, unit: String = "") -> String {
    guard let value else { return "–" }
    let rounded = (value * 100).rounded() / 100
    let number = rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded)
    return unit.isEmpty ? number : "\(number) \(unit)"
  }

  /// The value a first press picks when none is chosen: the range's minimum for "+", its maximum for "-", on the step grid.
  /// Nothing is invented: the person's press chooses the end they moved towards. Afterwards the editor steps as usual.
  public static func firstValue(increase: Bool, min lower: Double, max upper: Double, step: Double) -> Double {
    snap(increase ? lower : upper, min: lower, max: upper, step: step)
  }

  /// `value` clamped to `min...max`, then on the nearest step counted from `min`; float noise is rounded away.
  public static func snap(_ value: Double, min lower: Double, max upper: Double, step: Double) -> Double {
    let clamped = Swift.min(Swift.max(value, lower), upper)
    guard step > 0 else { return clamped }
    let snapped = lower + ((clamped - lower) / step).rounded() * step
    return (Swift.min(Swift.max(snapped, lower), upper) * 1_000_000).rounded() / 1_000_000
  }
}

// MARK: Wire

extension WatchTilesWire {
  /// `getDetail`: the whole card of one device. `ifChangedSince` is the revision of the detail the page holds.
  public static func detailRequest(
    hub: URL, token: String, deviceId: Int, locale: String, ifChangedSince: String?, choiceFrom: Int? = nil,
    timeout: TimeInterval = 10
  ) -> URLRequest? {
    guard deviceId > 0 else { return nil }
    var input: [String: Any] = ["deviceId": deviceId, "locale": locale]
    if let choiceFrom { input["choiceFrom"] = choiceFrom }
    if let ifChangedSince, !ifChangedSince.isEmpty { input["ifChangedSince"] = ifChangedSince }
    return query(hub: hub, token: token, procedure: "getDetail", input: input, timeout: timeout)
  }

  /// `POST /trpc/deviceTiles.runControl`. `unlocked: true` is sent only after the viewer confirmed on the watch (the
  /// watch worn and unlocked is the authentication); a request that was not confirmed leaves it out, so a guarded
  /// call the hub holds back answers `phone-locked`.
  public static func controlRequest(
    hub: URL, token: String, deviceId: Int, command: WatchControlCommand, unlocked: Bool, locale: String,
    choiceFrom: Int? = nil, timeout: TimeInterval = 10
  ) -> URLRequest? {
    guard deviceId > 0, !command.controlId.isEmpty else { return nil }
    var input: [String: Any] = ["deviceId": deviceId, "controlId": command.controlId, "locale": locale]
    if let choiceFrom { input["choiceFrom"] = choiceFrom }
    if let value = command.value { input["value"] = value.json }
    if unlocked { input["unlocked"] = true }
    guard let data = envelope(input),
      var request = WatchHubWire.json(
        WatchHubWire.request(hub, path: procedurePrefix + "runControl", method: "POST"), body: nil, bearer: token)
    else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = data
    request.timeoutInterval = timeout
    return request
  }

  private static func icon(_ value: Any?) -> String? {
    guard let key = value as? String, !key.isEmpty else { return nil }
    return key
  }

  private static func decodeControl(_ value: Any?) -> WatchDetailControl? {
    guard let raw = value as? [String: Any], let kind = raw["kind"] as? String, let id = raw["id"] as? String, !id.isEmpty,
      let label = text(raw["label"])
    else { return nil }
    switch kind {
    case "action":
      return .action(
        id: id, label: label, icon: icon(raw["icon"]) ?? "circle", primary: raw["emphasis"] as? String == "primary",
        // A control that names a confirm kind asks, whatever the kind.
        confirm: WatchTileConfirm.decode(raw["confirm"]))
    case "toggle": return .toggle(id: id, label: label, on: raw["on"] as? Bool)
    case "slider":
      guard let min = double(raw["min"]), let max = double(raw["max"]), let step = double(raw["step"]), step > 0, max > min
      else { return nil }
      return .slider(id: id, label: label, value: double(raw["value"]), min: min, max: max, step: step, unit: raw["unit"] as? String ?? "")
    case "picker":
      let options: [WatchTileModeOption] = (raw["options"] as? [Any] ?? []).compactMap { entry in
        guard let option = entry as? [String: Any], let value = option["value"] as? String, let label = text(option["label"])
        else { return nil }
        return WatchTileModeOption(value: value, label: label)
      }
      return options.isEmpty ? nil : .picker(id: id, label: label, current: raw["current"] as? String, options: options)
    case "number":
      return .number(id: id, label: label, value: double(raw["value"]), step: double(raw["step"]), unit: raw["unit"] as? String ?? "")
    case "text": return .text(id: id, label: label, value: raw["value"] as? String)
    default: return nil
    }
  }

  /// `lit`: the tile's own; a pill, a fact and a badge carry none, so a tone this build does not know reads by the device's.
  private static func decodeRow(_ value: Any?, lit: Bool?) -> WatchDetailRow? {
    guard let raw = value as? [String: Any], let id = raw["id"] as? String, !id.isEmpty else { return nil }
    let pills: [WatchDetailPill] = (raw["pills"] as? [Any] ?? []).compactMap { entry in
      guard let pill = entry as? [String: Any], let words = text(pill["text"]) else { return nil }
      return WatchDetailPill(icon: icon(pill["icon"]), text: words, tone: WatchTileTone.decode(pill["tone"], lit: lit))
    }
    return WatchDetailRow(
      id: id, icon: icon(raw["icon"]) ?? "circle", label: text(raw["label"]), status: text(raw["status"]), pills: pills,
      controls: (raw["controls"] as? [Any] ?? []).compactMap(decodeControl))
  }

  static func decodeDetailBody(_ value: Any?) -> WatchDetail? {
    guard let raw = value as? [String: Any], let tile = decodeTile(raw["tile"]) else { return nil }
    let facts: [WatchDetailFact] = (raw["facts"] as? [Any] ?? []).compactMap { entry in
      guard let fact = entry as? [String: Any], let id = fact["id"] as? String, let words = text(fact["text"]) else { return nil }
      return WatchDetailFact(id: id, icon: icon(fact["icon"]), text: words, tone: WatchTileTone.decode(fact["tone"], lit: tile.lit))
    }
    let badges: [WatchDetailBadge] = (raw["badges"] as? [Any] ?? []).compactMap { entry in
      guard let badge = entry as? [String: Any], let id = badge["id"] as? String, let key = icon(badge["icon"]),
        let words = text(badge["label"])
      else { return nil }
      return WatchDetailBadge(
        id: id, icon: key, tone: WatchTileTone.decode(badge["tone"], lit: tile.lit), value: double(badge["value"]), label: words)
    }
    return WatchDetail(
      tile: tile, facts: facts, badges: badges,
      rows: (raw["rows"] as? [Any] ?? []).compactMap { decodeRow($0, lit: tile.lit) })
  }

  /// `getDetail`'s answer. A null (the device is not readable by this credential) is `missing`; a 401 on the controls
  /// plane says nothing about the pairing.
  public static func decodeDetail(status: Int, data: Data) -> WatchDetailAnswer {
    switch effectiveStatus(status, data: data) {
    case 200..<300:
      guard let root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
        let result = root["result"] as? [String: Any], let inner = result["data"] as? [String: Any],
        let json = inner["json"]
      else { return .unavailable }
      if json is NSNull { return .missing }
      guard let body = json as? [String: Any] else { return .unavailable }
      if body["unchanged"] as? Bool == true { return .unchanged }
      if body["detail"] is NSNull { return .missing }
      guard let detail = decodeDetailBody(body["detail"]) else { return .unavailable }
      return .detail(detail, revision: body["revision"] as? String)
    case 401, 403, 404: return .unauthorized
    default: return .unavailable
    }
  }
}

// MARK: Page state

/// What the detail page shows across answers: the held detail is never wiped by a failure to serve, and a known
/// absence is not a failure.
public struct WatchDetailState: Equatable {
  public enum Status: Equatable {
    case loading, shown, missing, unauthorized, unavailable
  }

  public private(set) var status: Status = .loading
  public private(set) var detail: WatchDetail?
  public private(set) var revision: String?

  public init() {}

  /// Sent with the next read only while a detail is held: a revision without one would answer "unchanged" for nothing.
  public var ifChangedSince: String? { detail == nil ? nil : revision }

  public mutating func apply(_ answer: WatchDetailAnswer) {
    switch answer {
    case .detail(let next, let revision):
      detail = next
      self.revision = revision
      status = .shown
    case .unchanged:
      if detail == nil { status = .unavailable }
    case .missing:
      detail = nil
      revision = nil
      status = .missing
    case .unauthorized:
      detail = nil
      revision = nil
      status = .unauthorized
    case .unavailable:
      if detail == nil { status = .unavailable }
    }
  }
}

// MARK: Control phases

public enum WatchControlPhase: Equatable {
  case idle
  /// The confirm sheet is up; nothing has been sent.
  case confirming
  /// Sent; `unlocked` says the request carried the viewer's confirmation.
  case running(unlocked: Bool)
  case done
  case failed(WatchRowFailure)
}

public enum WatchControlEffect: Equatable {
  case none
  case confirm
  case run(unlocked: Bool)
}

/// The phases of every control of the page. A control asks first when its tile is guarded or the control names a
/// confirm kind; anything else is sent unconfirmed, and a `phone-locked` answer to that (the hub holds a guarded call
/// back) raises the same sheet once, then retries with the confirmation.
public struct WatchControlBoard: Equatable {
  public private(set) var phases: [String: WatchControlPhase] = [:]
  private var commands: [String: WatchControlCommand] = [:]

  public init() {}

  public func phase(of id: String) -> WatchControlPhase { phases[id] ?? .idle }
  public func command(for id: String) -> WatchControlCommand? { commands[id] }

  public mutating func submit(_ command: WatchControlCommand, tileGuarded: Bool) -> WatchControlEffect {
    switch phase(of: command.controlId) {
    case .running, .confirming: return .none
    case .idle, .done, .failed: break
    }
    commands[command.controlId] = command
    if tileGuarded || command.confirm != nil {
      raiseConfirm(command.controlId)
      return .confirm
    }
    phases[command.controlId] = .running(unlocked: false)
    return .run(unlocked: false)
  }

  /// The sheet's own button: the only way a confirmed request is sent.
  public mutating func confirm(_ id: String) -> WatchControlEffect {
    guard phase(of: id) == .confirming else { return .none }
    phases[id] = .running(unlocked: true)
    return .run(unlocked: true)
  }

  public mutating func cancel(_ id: String) {
    if phase(of: id) == .confirming { phases[id] = .idle }
  }

  /// The page went away with runs in flight: their answers will never arrive, so each is
  /// settled to idle and can be sent again. A control waiting for its confirm is left alone.
  public mutating func abandonRunning() {
    for (id, phase) in phases {
      if case .running = phase { phases[id] = .idle }
    }
  }

  /// The answer of a run. `.confirm` is the escalation: an unconfirmed request the hub answered `phone-locked`.
  public mutating func finish(_ id: String, _ outcome: WatchRunOutcome) -> WatchControlEffect {
    guard case .running(let unlocked) = phase(of: id) else { return .none }
    switch outcome {
    case .done: phases[id] = .done
    case .refused(.phoneLocked) where !unlocked:
      raiseConfirm(id)
      return .confirm
    case .refused(let reason): phases[id] = .failed(.refused(reason))
    case .unavailable, .unpaired: phases[id] = .failed(.unavailable)
    }
    return .none
  }

  private mutating func raiseConfirm(_ id: String) {
    // One sheet at a time.
    for (other, phase) in phases where phase == .confirming && other != id { phases[other] = .idle }
    phases[id] = .confirming
  }
}

public enum WatchDetailText {
  public enum Label: Equatable {
    case missing, set, nothingToShow
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let key: String
    switch label {
    case .missing: key = "watch.detail.missing"
    case .set: key = "watch.detail.set"
    case .nothingToShow: key = "watch.detail.nothingToShow"
    }
    return NativeText.text(key, [:], preferredLanguages: preferredLanguages)
  }

  /// The words under a control after its last run: nothing while idle or done.
  public static func line(of phase: WatchControlPhase, preferredLanguages: [String] = Locale.preferredLanguages) -> String? {
    switch phase {
    case .idle, .confirming, .done: return nil
    case .running: return WatchRowText.text(.working, preferredLanguages: preferredLanguages)
    case .failed(.refused(let reason)): return WatchRowText.text(.refusal(reason), preferredLanguages: preferredLanguages)
    case .failed(.unavailable): return WatchRowText.text(.didNotRespond, preferredLanguages: preferredLanguages)
    }
  }
}
