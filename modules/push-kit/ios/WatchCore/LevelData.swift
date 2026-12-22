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

  public init(
    design: WidgetDesign, tile: WatchTile, values: [String: WidgetValue] = [:], commands: [String: WidgetCommand] = [:],
    controls: [String: WidgetControl] = [:], label: String? = nil, slot: String? = nil
  ) {
    self.design = design
    self.tile = tile
    self.values = values
    self.commands = commands
    self.controls = controls
    self.label = label
    self.slot = slot
  }

  /// The name the cell shows.
  public var name: String { label ?? design.name }
}

/// The glyph of a tile action (`LEVEL_ACTION_ICONS` in the hub's `level-icons.ts`), by its catalogue key. An action this table
/// does not name draws the neutral key; `scripts/check-level-action-icons.mjs` holds it to the catalog and, once the types pin exports it, to the hub's table; the table is the only place a Swift file names an action id for a glyph.
enum LevelActionIcons {
  static let fallback = "sliders-horizontal"
  private static let keys: [String: String] = [
    "turnOn": "power", "turnOff": "power", "lock": "lock", "unlock": "lock-open", "retry": "refresh-cw", "open": "arrow-up",
    "close": "arrow-down", "stop": "square", "silence": "bell-off", "sound": "bell-ring", "feed": "utensils", "armAway": "shield",
    "armHome": "house", "armNight": "moon", "disarm": "shield-off", "cancel": "x", "run": "play", "start": "play",
    "resume": "play", "play": "play", "pause": "pause", "dock": "house", "snapshot": "camera",
  ]

  static func key(_ action: String) -> String { keys[action] ?? fallback }
}

enum LevelData {
  /// The hub's `device.open` action word (`WIDGET_COMMAND_OPEN_ACTION`): the command that opens the device's own page.
  static let openAction = "device.open"

  /// The words the hub names a confirmation by (`TileConfirm`), as a command carries them.
  static func confirmWord(_ confirm: WatchTileConfirm) -> String {
    switch confirm {
    case .unlock: return "unlock"
    case .disarm: return "disarm"
    case .garageOpen: return "garage-open"
    case .other: return "confirm"
    }
  }

  /// What a tap on the tile's primary does: run it through the existing intent, or open the device when it asks first, wants
  /// an input the widget cannot carry, or runs on the client. nil when the tile has no primary or the model gates it (a
  /// read-only tile draws no button, it is not broken).
  static func primaryCommand(_ tile: WatchTile, slot: String?) -> (action: WidgetAction, command: WidgetCommand)? {
    guard let primary = tile.primary, !tile.primaryGated, case .device(let id) = tile.ref else { return nil }
    if primary.confirm != nil || primary.needsInput || primary.local {
      let confirm = primary.confirm.map(confirmWord)
      return (.deviceOpen, WidgetCommand(ref: .device(id), action: openAction, slot: slot, confirm: confirm))
    }
    return (.deviceRun, WidgetCommand(ref: .device(id), action: primary.id, guarded: tile.guarded, slot: slot))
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
      if let confirm = primary.confirm { record["primary.confirm"] = .text(confirmWord(confirm)) }
      record["primary.needsInput"] = .flag(primary.needsInput)
      record["primary.local"] = .flag(primary.local)
    }
    if let run = primaryCommand(tile, slot: device.slot) { record["primary"] = .command(run.command) }
    for secondary in tile.secondary {
      switch secondary {
      case .level(let value, _): number(&record, "level", value)
      case .speed(let value, _): number(&record, "speed", value)
      case .position(let value, _): number(&record, "position", value)
      case .setpoint(let value, _, _, _, _): number(&record, "setpoint", value)
      case .modes(let current, _): if let current { record["secondary.modes.current"] = .text(current) }
      }
    }
    return record
  }

  private static func number(_ record: inout WidgetItem, _ type: String, _ value: Double?) {
    if let value { record["secondary.\(type).value"] = .number(value) }
  }

  /// The data a level design reads. Commands and controls are stamped with the hub the tile came from.
  static func data(_ device: LevelDevice) -> WidgetData {
    var data = WidgetData()
    data.values = device.values
    data.records["tile"] = tileRecord(device)
    data.records["commands"] = device.commands.mapValues { .command($0.stamped(slot: device.slot)) }
    data.records["controls"] = device.controls.mapValues { .controls([$0.stamped(slot: device.slot)]) }
    return data
  }
}
