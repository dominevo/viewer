import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The data side of a level design (planning#1417). The hub's level design is STATE-FREE: it binds `tile.*`, `<readingId>`,
// `commands.<id>` and `controls.<id>`, and this builds what those binds read from the device's tile, the reads of its
// readings and the maps the same hub answer carries. Nothing here knows a device kind: a bind that reads nothing is a bind
// that draws the dash or a placeholder, never a value made up.

/// One device at the level it is drawn: everything the pure interpreter needs, as the widget extension has it after a read.
public struct LevelDevice {
  public let design: WidgetDesign
  public let tile: WatchTile
  /// The reads of the design's value sources (`readValues`), by source key. A source with no entry reads as the dash.
  public let values: [String: WidgetValue]
  /// The maps the hub's answer carries next to the design.
  public let commands: [String: WidgetCommand]
  public let controls: [String: WidgetControl]
  /// The placement's own label; the design's name when nil (`label ?? design.name`).
  public let label: String?
  /// The hub the tile was read from: every command is stamped with it, so a tap runs only while that hub is signed in.
  public let slot: String?
  /// The value of the person's own the tile and the design were read under ("Values shown", planning#1640); nil for the automatic
  /// one. Every command of the cell carries it, so a tap runs on the tile that was drawn.
  public let ownValue: String?
  /// The hub's name of that value ("Humidity"), set only where the widget draws the same device more than once: it leads the
  /// cell's name, so two cells of one device can be told apart. nil everywhere else.
  public let valueLabel: String?

  public init(
    design: WidgetDesign, tile: WatchTile, values: [String: WidgetValue] = [:], commands: [String: WidgetCommand] = [:],
    controls: [String: WidgetControl] = [:], label: String? = nil, slot: String? = nil, ownValue: String? = nil, valueLabel: String? = nil
  ) {
    self.ownValue = ownValue
    self.valueLabel = valueLabel
    self.design = design
    self.tile = tile
    self.values = values
    self.commands = commands
    self.controls = controls
    self.label = label
    self.slot = slot
  }

  /// The name the cell shows.
  public var name: String {
    let own = label ?? design.name
    return valueLabel.map { "\($0) · \(own)" } ?? own
  }

  /// What the tile reads under the value the person chose; nil for an automatic cell and for a value the hub did not answer.
  /// A cell that draws no value of its own (the square one, the narrow row beside a stepper) draws this one.
  var chosenValue: String? { ownValue == nil ? nil : tile.value.flatMap { $0.isEmpty ? nil : $0 } }

  /// The same device under a placement's own label (a saved grid's cell); nil keeps the name it has.
  public func labelled(_ label: String?) -> LevelDevice {
    LevelDevice(
      design: design, tile: tile, values: values, commands: commands, controls: controls, label: label ?? self.label, slot: slot,
      ownValue: ownValue, valueLabel: valueLabel)
  }

  /// The same cell named after its value (nil: by its own name alone).
  func named(after valueLabel: String?) -> LevelDevice {
    LevelDevice(
      design: design, tile: tile, values: values, commands: commands, controls: controls, label: label, slot: slot, ownValue: ownValue,
      valueLabel: valueLabel)
  }
}

enum LevelData {
  /// The hub's `device.open` action word (`WIDGET_COMMAND_OPEN_ACTION`): the command that opens the device's own page.
  static let openAction = "device.open"

  /// The words the hub names a confirmation by (`TileConfirm`), as a command carries them. A kind this build does not know has no
  /// word: the device's page opens without a prompt, and nothing runs.
  static func confirmWord(_ confirm: WatchTileConfirm) -> String? { confirm.word }

  /// What a tap on the tile's primary does: run it through the existing intent, or open the device when it asks first, wants
  /// an input the widget cannot carry, or runs on the client. nil when the tile has no primary or the model gates it (a
  /// read-only tile draws no button, it is not broken).
  static func primaryCommand(_ tile: WatchTile, slot: String?) -> (action: WidgetAction, command: WidgetCommand)? {
    tile.primary.flatMap { command($0, tile, slot: slot) }
  }

  /// The same for any one action of the tile: its primary, or one direction of an unknown state's pair (planning#1465). The
  /// confirmation, the input and the client-side run are the action's own, so a direction that asks first still asks.
  static func command(_ primary: WatchTileAction, _ tile: WatchTile, slot: String?) -> (action: WidgetAction, command: WidgetCommand)? {
    guard !tile.primaryGated, case .device(let id) = tile.ref else { return nil }
    let ask = WidgetAsk.word(primary.id, .none, on: tile)
    if primary.confirm != nil || ask != nil || primary.needsInput || primary.local {
      let confirm = primary.confirm.map(confirmWord) ?? ask
      return (.deviceOpen, WidgetCommand(ref: .device(id), action: openAction, slot: slot, confirm: confirm, choiceFrom: tile.choiceFrom))
    }
    return (.deviceRun, WidgetCommand(ref: .device(id), action: primary.id, guarded: tile.guarded, slot: slot, choiceFrom: tile.choiceFrom))
  }

  /// The `tile` record: `stateText`, `value`, `icon`, `tone`, `primary` (the command), `primary.id` (read as the glyph key of the
  /// action, which is what the button's icon binds), `primary.label`, `primary.confirm`, and `secondary.<type>.value|current`.
  static func tileRecord(_ device: LevelDevice) -> WidgetItem {
    let tile = device.tile
    var record: WidgetItem = [
      "stateText": .text(tile.stateText), "icon": .text(tile.icon), "tone": .ink(WidgetTileItems.ink(tile.tone)),
    ]
    if let value = tile.value { record["value"] = .text(value) }
    if let primary = tile.primary {
      record["primary.id"] = .text(LevelActionIcons.key(primary.id))
      record["primary.label"] = .text(primary.label)
      if let word = primary.confirm.flatMap(confirmWord) { record["primary.confirm"] = .text(word) }
      record["primary.needsInput"] = .flag(primary.needsInput)
      record["primary.local"] = .flag(primary.local)
    }
    if let run = primaryCommand(tile, slot: device.slot) { record["primary"] = .command(run.command.valuing(device.ownValue)) }
    for secondary in tile.secondary {
      switch secondary {
      case .level(let value, _): number(&record, "level", value)
      case .speed(let value, _): number(&record, "speed", value)
      case .position(let value, _): number(&record, "position", value)
      case .setpoint(let value, _, _, _, _): number(&record, "setpoint", value)
      case .modes(let current, _): if let current { record["secondary.modes.current"] = .text(current) }
      }
    }
    if let oscillation = tile.oscillation { oscillationFields(&record, oscillation) }
    return record
  }

  /// `oscillation.on`, then per axis `oscillation.<axis>.on|sweeping|fixed|span|from|to|angle` and `oscillation.<axis>.can.<step>`:
  /// the flags and the hub's own words. A word the hub sent as null is no field (the control draws the dash, a chip unselected), and
  /// an axis the tile does not carry has none, so a group gated on it stays hidden.
  private static func oscillationFields(_ record: inout WidgetItem, _ oscillation: WatchTileOscillation) {
    if let on = oscillation.on { record["oscillation.on"] = .flag(on) }
    for (name, axis) in [("horizontal", oscillation.horizontal), ("vertical", oscillation.vertical)] {
      guard let axis else { continue }
      let key = "oscillation.\(name)"
      if let on = axis.on { record["\(key).on"] = .flag(on) }
      record["\(key).sweeping"] = .flag(axis.sweeping)
      record["\(key).fixed"] = .flag(axis.fixed)
      for (field, word) in [("span", axis.span), ("from", axis.from), ("to", axis.to), ("angle", axis.angle)] {
        if let word { record["\(key).\(field)"] = .text(word) }
      }
      for (step, flag) in axis.can { record["\(key).can.\(step)"] = .flag(flag) }
    }
  }

  private static func number(_ record: inout WidgetItem, _ type: String, _ value: Double?) {
    if let value { record["secondary.\(type).value"] = .number(value) }
  }

  /// The data a level design reads. Commands and controls are stamped with the hub the tile came from.
  static func data(_ device: LevelDevice) -> WidgetData {
    var data = WidgetData()
    let from = device.tile.choiceFrom
    data.values = device.values.mapValues { $0.choosing(from) }
    data.records["tile"] = tileRecord(device)
    // The design names no container: every command it carries takes the choice of the tile it is drawn with (planning#1420).
    // Nor does it always say that a command asks (an older hub) or is guarded (the chips of an alarm): the tile says both.
    func own(_ command: WidgetCommand) -> WidgetCommand {
      WidgetAsk.marked(
        command.stamped(slot: device.slot).choosing(from).guarding(device.tile.guarded).valuing(device.ownValue), on: device.tile)
    }
    data.records["commands"] = device.commands.mapValues { .command(own($0)) }
    data.records["controls"] = device.controls.mapValues { .controls([$0.mapCommands(own)]) }
    return data
  }
}
