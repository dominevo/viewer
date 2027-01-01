import Foundation

// A command a widget button carries (planning#1399, devices widgets). It comes only from DATA (the hub's readValues answer
// or a tile the app mapped), never from the design document: a design names the item path of the command (`button.bind`),
// not the device, so a design cannot address a device by itself. The hub re-checks the caller's rights on every run.

/// What a tile is addressed by: a device, or a named action (an alarm mode set), as the hub's tile `ref` says.
public enum WidgetCommandRef: Equatable, Sendable, Codable {
  case device(Int)
  case action(String)

  private enum Key: String, CodingKey { case kind, deviceId, actionId }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    switch try container.decode(String.self, forKey: .kind) {
    case "device": self = .device(try container.decode(Int.self, forKey: .deviceId))
    case "action": self = .action(try container.decode(String.self, forKey: .actionId))
    case let other:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "unknown ref kind \(other)")
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    switch self {
    case .device(let id):
      try container.encode("device", forKey: .kind)
      try container.encode(id, forKey: .deviceId)
    case .action(let id):
      try container.encode("action", forKey: .kind)
      try container.encode(id, forKey: .actionId)
    }
  }
}

/// The value a command carries. `step` is RELATIVE (a thermostat's +1 step): it is resolved against the tile re-read at
/// tap time, never against the value the widget drew.
public enum WidgetOperand: Equatable, Sendable, Codable {
  case none
  case number(Double)
  case text(String)
  case step(Int)

  private enum Key: String, CodingKey { case kind, value }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    switch try container.decode(String.self, forKey: .kind) {
    case "none": self = .none
    case "number": self = .number(try container.decode(Double.self, forKey: .value))
    case "text": self = .text(try container.decode(String.self, forKey: .value))
    case "step": self = .step(try container.decode(Int.self, forKey: .value))
    case let other:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "unknown operand kind \(other)")
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    switch self {
    case .none: try container.encode("none", forKey: .kind)
    case .number(let value):
      try container.encode("number", forKey: .kind)
      try container.encode(value, forKey: .value)
    case .text(let value):
      try container.encode("text", forKey: .kind)
      try container.encode(value, forKey: .value)
    case .step(let value):
      try container.encode("step", forKey: .kind)
      try container.encode(value, forKey: .value)
    }
  }
}

public struct WidgetCommand: Equatable, Sendable, Codable {
  /// The one target: a device, or a named action. The hub derives the authority it checks the caller against from it.
  public let ref: WidgetCommandRef
  /// A tile action word (`TileActionId` / `TileValueActionId`); the hub validates it.
  public let action: String
  public let operand: WidgetOperand
  /// A guarded device runs only from the authenticated intent.
  public let guarded: Bool
  /// The hub (credential slot) the command was read from. A command with a slot runs only under that same slot; nil (a
  /// design that never named one) runs under whichever the widget reads with.
  public let slot: String?
  /// The confirmation the hub asks before this runs (`unlock`, `disarm`, `garage-open`...), as its word. A command that
  /// carries one opens the device (planning#1417): the device's page asks, the widget never runs it. An empty word is a question
  /// with no name: the page opens without a prompt.
  public let confirm: String?
  /// The container the tile this command was drawn from stands in for (planning#1420), handed back unchanged on the hub call so
  /// the stored choice of the main value and controls applies to the run as it did to the tile. nil for a tile that stands in
  /// for nothing, and for a command written before the field existed.
  public let choiceFrom: Int?

  /// The value the person chose for the cell this command was drawn in ("Values shown", planning#1640): a key the hub offered
  /// (`getOwnTileChoiceOptions`), handed back on the tap-time read and on the run so the hub looks the action up on the tile it
  /// drew. nil: the automatic value, and every command written before the field existed.
  public let ownValue: String?

  public init(
    ref: WidgetCommandRef, action: String, operand: WidgetOperand = .none, guarded: Bool = false, slot: String? = nil,
    confirm: String? = nil, choiceFrom: Int? = nil, ownValue: String? = nil
  ) {
    self.choiceFrom = choiceFrom
    self.confirm = confirm
    self.ref = ref
    self.action = action
    self.operand = operand
    self.guarded = guarded
    self.slot = slot
    self.ownValue = ownValue
  }

  private func copy(
    guarded: Bool? = nil, slot: String?? = nil, confirm: String?? = nil, choiceFrom: Int?? = nil, ownValue: String?? = nil
  ) -> WidgetCommand {
    WidgetCommand(
      ref: ref, action: action, operand: operand, guarded: guarded ?? self.guarded, slot: slot ?? self.slot,
      confirm: confirm ?? self.confirm, choiceFrom: choiceFrom ?? self.choiceFrom, ownValue: ownValue ?? self.ownValue)
  }

  /// The same command, stamped with the hub it was read from.
  public func stamped(slot: String?) -> WidgetCommand { copy(slot: .some(slot)) }

  /// The same command drawn from a tile that stands in for `choiceFrom` (nil: for nothing). A design's commands come from the
  /// hub's state-free design, which names no container: the viewer takes it from the tile it draws the design with.
  public func choosing(_ choiceFrom: Int?) -> WidgetCommand { copy(choiceFrom: .some(choiceFrom)) }

  /// The same command with the question it asks first (nil: none).
  public func asking(_ confirm: String?) -> WidgetCommand { copy(confirm: .some(confirm)) }

  /// The same command for a tile that is guarded (or not): a guard of the command's own is kept.
  public func guarding(_ tileGuarded: Bool) -> WidgetCommand { copy(guarded: guarded || tileGuarded) }

  /// The same command for a cell drawn with the person's own value (nil: the automatic one).
  public func valuing(_ ownValue: String?) -> WidgetCommand { copy(ownValue: .some(ownValue)) }

  /// The command as one string, the only shape an App Intent parameter carries it in.
  public var json: String? {
    (try? JSONEncoder().encode(self)).flatMap { String(data: $0, encoding: .utf8) }
  }

  /// nil for a string that is not a whole command.
  public init?(json: String) {
    guard let command = try? JSONDecoder().decode(WidgetCommand.self, from: Data(json.utf8)) else { return nil }
    self = command
  }

  private enum Key: String, CodingKey { case ref, action, operand, guarded, slot, confirm, choiceFrom, ownValue }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    ref = try container.decode(WidgetCommandRef.self, forKey: .ref)
    action = try container.decode(String.self, forKey: .action)
    operand = try container.decodeIfPresent(WidgetOperand.self, forKey: .operand) ?? .none
    guarded = try container.decodeIfPresent(Bool.self, forKey: .guarded) ?? false
    slot = try container.decodeIfPresent(String.self, forKey: .slot)
    confirm = (try? container.decodeIfPresent(String.self, forKey: .confirm)) ?? nil
    choiceFrom = (try? container.decodeIfPresent(Int.self, forKey: .choiceFrom)) ?? nil
    ownValue = (try? container.decodeIfPresent(String.self, forKey: .ownValue)) ?? nil
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(ref, forKey: .ref)
    try container.encode(action, forKey: .action)
    try container.encode(operand, forKey: .operand)
    try container.encode(guarded, forKey: .guarded)
    try container.encodeIfPresent(slot, forKey: .slot)
    try container.encodeIfPresent(confirm, forKey: .confirm)
    try container.encodeIfPresent(choiceFrom, forKey: .choiceFrom)
    try container.encodeIfPresent(ownValue, forKey: .ownValue)
  }
}
