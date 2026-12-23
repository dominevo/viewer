import Foundation

// The control strip of a device row (planning#1399, devices widgets): what the `controls` leaf draws. The data side
// (`WidgetControl`) is what an item carries; the draw side (`DrawControl`) is the same with the icon resolved and the
// selected chip marked, so the one SwiftUI host only paints.

/// One button of a strip, a stepper side or a chip. `icon` is a catalog key, `label` the text; a chip has a label.
public struct WidgetControlButton: Equatable, Sendable, Codable {
  public let id: String
  public let icon: String?
  public let label: String?
  /// What a tap runs; nil draws the button inert.
  public let command: WidgetCommand?

  /// The button is the device's current state (a switch's On while it is on): drawn filled with the tone, like a selected
  /// chip. Display only: it never changes which command runs or under which slot. The viewer sets it from the tile it
  /// read; a control decoded from JSON may carry it too. False when absent.
  public let selected: Bool
  /// The item path of the flag that says this button is the current one; the interpreter resolves it and a bind that reads
  /// nothing leaves the button unselected.
  public let selectedBind: String?
  /// The item path of the flag that says this button may be pressed (a step that would move nothing). Absent: always enabled. Present
  /// and not true (false, or a bind that reads nothing): drawn dimmed with no command, so nothing runs.
  public let enabledBind: String?

  public init(
    id: String, icon: String?, label: String?, command: WidgetCommand?, selected: Bool = false, selectedBind: String? = nil,
    enabledBind: String? = nil
  ) {
    self.selectedBind = selectedBind
    self.enabledBind = enabledBind
    self.id = id
    self.icon = icon
    self.label = label
    self.command = command
    self.selected = selected
  }

  private enum Key: String, CodingKey { case id, icon, label, command, selected, selectedBind, enabledBind }

  /// A command that cannot be read drops the command (an inert button), never the button.
  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    id = try container.decode(String.self, forKey: .id)
    icon = try? container.decodeIfPresent(String.self, forKey: .icon)
    label = try? container.decodeIfPresent(String.self, forKey: .label)
    // A slot in hub data is never believed: only the viewer stamps the hub a command was read from (`stamped(slot:)`).
    let decoded = (try? container.decodeIfPresent(WidgetCommand.self, forKey: .command)) ?? nil
    command = decoded?.stamped(slot: nil)
    selected = ((try? container.decodeIfPresent(Bool.self, forKey: .selected)) ?? nil) ?? false
    selectedBind = (try? container.decodeIfPresent(String.self, forKey: .selectedBind)) ?? nil
    enabledBind = (try? container.decodeIfPresent(String.self, forKey: .enabledBind)) ?? nil
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(id, forKey: .id)
    try container.encodeIfPresent(icon, forKey: .icon)
    try container.encodeIfPresent(label, forKey: .label)
    try container.encodeIfPresent(command, forKey: .command)
    if selected { try container.encode(true, forKey: .selected) }
    try container.encodeIfPresent(selectedBind, forKey: .selectedBind)
    try container.encodeIfPresent(enabledBind, forKey: .enabledBind)
  }
}

public enum WidgetControl: Equatable, Sendable, Codable {
  /// One segmented row of buttons (a cover's up / stop / down, a switch's Off / On).
  case buttons([WidgetControlButton])
  /// `minus`, the value as the hub formats it, `plus`. `valueBind` is the item path of the current value as text: when the control
  /// has one, a bind that reads nothing draws the dash, never the literal `value` (the placeholder the hub wrote).
  case stepper(minus: WidgetControlButton, value: String, plus: WidgetControlButton, valueBind: String? = nil)
  /// Content-sized chips; the one whose id is `selected` is filled with the tone. `selectedBind` is the item path that reads
  /// the id of the current one (planning#1417), used when the control carries no `selected` of its own.
  case chips([WidgetControlButton], selected: String?, selectedBind: String? = nil)
  /// A level slider (planning#1417): `valueBind` is the item path of the current value, absent when the device has no read
  /// path for it, and then the slider draws a placeholder, never a made-up value.
  /// It is drawn as - / + buttons that move the value by `buttonStep` (the `step` when absent), clamped to `min...max`.
  case slider(valueBind: String?, min: Double, max: Double, step: Double, buttonStep: Double? = nil, unit: String, command: WidgetCommand)

  private enum Key: String, CodingKey {
    case kind, buttons, minus, value, plus, chips, selected, selectedBind, valueBind, min, max, step, buttonStep, unit, command
  }

  /// An unknown kind or an unreadable item throws: `WidgetControlList` drops that one control and keeps the rest.
  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    switch try container.decode(String.self, forKey: .kind) {
    case "buttons": self = .buttons(try container.decode([WidgetControlButton].self, forKey: .buttons))
    case "stepper":
      self = .stepper(
        minus: try container.decode(WidgetControlButton.self, forKey: .minus), value: try container.decode(String.self, forKey: .value),
        plus: try container.decode(WidgetControlButton.self, forKey: .plus),
        valueBind: (try? container.decodeIfPresent(String.self, forKey: .valueBind)) ?? nil)
    case "chips":
      self = .chips(
        try container.decode([WidgetControlButton].self, forKey: .chips), selected: try container.decodeIfPresent(String.self, forKey: .selected),
        selectedBind: (try? container.decodeIfPresent(String.self, forKey: .selectedBind)) ?? nil)
    case "slider":
      let command = try container.decode(WidgetCommand.self, forKey: .command)
      self = .slider(
        valueBind: (try? container.decodeIfPresent(String.self, forKey: .valueBind)) ?? nil, min: try container.decode(Double.self, forKey: .min),
        max: try container.decode(Double.self, forKey: .max), step: try container.decode(Double.self, forKey: .step),
        buttonStep: (try? container.decodeIfPresent(Double.self, forKey: .buttonStep)) ?? nil,
        unit: try container.decode(String.self, forKey: .unit), command: command.stamped(slot: nil))
    case let other:
      throw DecodingError.dataCorruptedError(forKey: .kind, in: container, debugDescription: "unknown control kind \(other)")
    }
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    switch self {
    case .buttons(let buttons):
      try container.encode("buttons", forKey: .kind)
      try container.encode(buttons, forKey: .buttons)
    case .stepper(let minus, let value, let plus, let valueBind):
      try container.encode("stepper", forKey: .kind)
      try container.encode(minus, forKey: .minus)
      try container.encode(value, forKey: .value)
      try container.encode(plus, forKey: .plus)
      try container.encodeIfPresent(valueBind, forKey: .valueBind)
    case .chips(let chips, let selected, let selectedBind):
      try container.encode("chips", forKey: .kind)
      try container.encode(chips, forKey: .chips)
      try container.encodeIfPresent(selected, forKey: .selected)
      try container.encodeIfPresent(selectedBind, forKey: .selectedBind)
    case .slider(let valueBind, let min, let max, let step, let buttonStep, let unit, let command):
      try container.encode("slider", forKey: .kind)
      try container.encodeIfPresent(buttonStep, forKey: .buttonStep)
      try container.encodeIfPresent(valueBind, forKey: .valueBind)
      try container.encode(min, forKey: .min)
      try container.encode(max, forKey: .max)
      try container.encode(step, forKey: .step)
      try container.encode(unit, forKey: .unit)
      try container.encode(command, forKey: .command)
    }
  }
}

/// The controls field as the wire carries it: a bare array in which a control that cannot be read is dropped, never the
/// whole field.
public struct WidgetControlList: Equatable, Sendable, Codable {
  public let controls: [WidgetControl]

  public init(controls: [WidgetControl]) { self.controls = controls }

  private struct Lenient: Decodable {
    let value: WidgetControl?
    init(from decoder: Decoder) throws { value = try? WidgetControl(from: decoder) }
  }

  public init(from decoder: Decoder) throws {
    controls = try decoder.singleValueContainer().decode([Lenient].self).compactMap(\.value)
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.singleValueContainer()
    try container.encode(controls)
  }
}

/// The opacity of a role's colour wherever the engine draws it as a soft fill: a `soft` box, a control segment, a
/// timeline bar. One value, so the three read as the same tint.
public enum WidgetSoft {
  public static let fillAlpha = 0.25
}

public struct DrawControlButton: Equatable, Sendable {
  public let id: String
  /// A catalog key that exists in the generated catalog, or nil.
  public let icon: String?
  public let label: String?
  public let command: WidgetCommand?
  public let selected: Bool

  public init(id: String, icon: String?, label: String?, command: WidgetCommand?, selected: Bool) {
    self.id = id
    self.icon = icon
    self.label = label
    self.command = command
    self.selected = selected
  }
}

public enum DrawControl: Equatable, Sendable {
  case buttons([DrawControlButton])
  case stepper(minus: DrawControlButton, value: String, plus: DrawControlButton)
  case chips([DrawControlButton])
}

extension WidgetControlButton {
  /// The same button with its command stamped for the hub it was read from.
  public func stamped(slot: String?) -> WidgetControlButton {
    WidgetControlButton(id: id, icon: icon, label: label, command: command?.stamped(slot: slot), selected: selected, selectedBind: selectedBind,
      enabledBind: enabledBind)
  }
}

extension WidgetControlButton {
  /// The same button with its command drawn from a tile that stands in for `choiceFrom` (planning#1420).
  public func choosing(_ choiceFrom: Int?) -> WidgetControlButton {
    WidgetControlButton(id: id, icon: icon, label: label, command: command?.choosing(choiceFrom), selected: selected, selectedBind: selectedBind,
      enabledBind: enabledBind)
  }
}

extension WidgetControl {
  /// The same control with every command drawn from a tile that stands in for `choiceFrom` (planning#1420).
  public func choosing(_ choiceFrom: Int?) -> WidgetControl {
    switch self {
    case .buttons(let buttons): return .buttons(buttons.map { $0.choosing(choiceFrom) })
    case .stepper(let minus, let value, let plus, let valueBind):
      return .stepper(minus: minus.choosing(choiceFrom), value: value, plus: plus.choosing(choiceFrom), valueBind: valueBind)
    case .chips(let chips, let selected, let selectedBind):
      return .chips(chips.map { $0.choosing(choiceFrom) }, selected: selected, selectedBind: selectedBind)
    case .slider(let valueBind, let min, let max, let step, let buttonStep, let unit, let command):
      return .slider(valueBind: valueBind, min: min, max: max, step: step, buttonStep: buttonStep, unit: unit, command: command.choosing(choiceFrom))
    }
  }

  /// The same control with every command stamped for the hub it was read from (a command runs only under that slot).
  public func stamped(slot: String?) -> WidgetControl {
    switch self {
    case .buttons(let buttons): return .buttons(buttons.map { $0.stamped(slot: slot) })
    case .stepper(let minus, let value, let plus, let valueBind):
      return .stepper(minus: minus.stamped(slot: slot), value: value, plus: plus.stamped(slot: slot), valueBind: valueBind)
    case .chips(let chips, let selected, let selectedBind):
      return .chips(chips.map { $0.stamped(slot: slot) }, selected: selected, selectedBind: selectedBind)
    case .slider(let valueBind, let min, let max, let step, let buttonStep, let unit, let command):
      return .slider(valueBind: valueBind, min: min, max: max, step: step, buttonStep: buttonStep, unit: unit, command: command.stamped(slot: slot))
    }
  }
}
