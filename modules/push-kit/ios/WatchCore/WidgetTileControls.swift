import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The controls of a device row in a Devices widget and the commands they carry (planning#1399, phase 2).
///
/// They are derived on the phone from the tile the hub sent (`secondary[]` and `primary`), exactly as the watch derives its
/// extras: the design document never names a device or an action. A command is only ever run after it is checked again
/// against a tile read at tap time (`offers`), and the hub re-checks the caller's rights on `run`. A command that asks first
/// (`WidgetAsk`) carries its question and opens the device's page instead of running.
public enum WidgetTileControls {
  /// A command the tile offers, with the value it sends. `value` is nil for an action with no value.
  public struct Offer: Equatable {
    public let value: WatchRunValue?
  }

  // MARK: Controls

  /// The control strip of a tile, in the order the tile carries them (a switch first). A camera and a gated tile have none.
  public static func controls(_ tile: WatchTile, languages: [String] = Locale.preferredLanguages) -> [WidgetControl] {
    guard tile.extrasRunnable else { return [] }
    var out: [WidgetControl] = []
    if let toggle = toggle(tile, languages: languages) { out.append(toggle) }
    for secondary in tile.secondary {
      switch secondary {
      case .position(_, let canStop): out.append(position(tile, canStop: canStop))
      case .modes(let current, let options): out.append(modes(tile, current: current, options: options))
      case .setpoint(let value, let unit, _, _, _):
        out += stepper(tile, id: "setpoint", action: "setSetpoint", value: value, unit: unit)
      case .level(let value, _): out += stepper(tile, id: "level", action: "setLevel", value: value, unit: "%")
      case .speed(let value, _): out += stepper(tile, id: "speed", action: "setSpeed", value: value, unit: "%")
      }
    }
    return out
  }

  /// The tile's primary action as a command, for a tap on a compact cell; nil when the tile cannot run it from a widget.
  public static func primary(_ tile: WatchTile) -> WidgetCommand? {
    guard tile.runnable, let primary = tile.primary else { return nil }
    return command(tile, primary.id, .none, guarded: tile.guarded || primary.needsConfirm)
  }

  private static func command(_ tile: WatchTile, _ action: String, _ operand: WidgetOperand, guarded: Bool? = nil) -> WidgetCommand {
    WidgetAsk.marked(
      WidgetCommand(
        ref: ref(tile), action: action, operand: operand, guarded: guarded ?? tile.guarded, choiceFrom: tile.choiceFrom), on: tile)
  }

  private static func ref(_ tile: WatchTile) -> WidgetCommandRef {
    switch tile.ref {
    case .device(let id): return .device(id)
    case .action(let id): return .action(id)
    }
  }

  private static func button(
    _ id: String, icon: String? = nil, label: String? = nil, _ command: WidgetCommand?, selected: Bool = false
  ) -> WidgetControlButton {
    WidgetControlButton(id: id, icon: icon, label: label, command: command, selected: selected)
  }

  /// A plain Off / On pair for a tile whose primary toggles.
  private static func toggle(_ tile: WatchTile, languages: [String]) -> WidgetControl? {
    guard tile.runnable, let primary = tile.primary, primary.id == "turnOn" || primary.id == "turnOff" else { return nil }
    let guarded = tile.guarded || primary.needsConfirm
    // The segment of the state the device is in: the hub's state word, else the action it does not offer (a switch
    // that offers turnOff is on). Another state (unknown, offline) marks neither.
    let on: Bool? = tile.state.isEmpty ? primary.id == "turnOff" : (tile.state == "on" ? true : (tile.state == "off" ? false : nil))
    return .buttons([
      button(
        "switch.off", label: NativeText.text("widget.state.off", [:], preferredLanguages: languages),
        command(tile, "turnOff", .none, guarded: guarded), selected: on == false),
      button(
        "switch.on", label: NativeText.text("widget.state.on", [:], preferredLanguages: languages),
        command(tile, "turnOn", .none, guarded: guarded), selected: on == true),
    ])
  }

  private static func position(_ tile: WatchTile, canStop: Bool) -> WidgetControl {
    var buttons = [button("position.up", icon: "chevron-up", command(tile, "setPosition", .number(100)))]
    if canStop { buttons.append(button("position.stop", icon: LevelActionIcons.key("stop"), command(tile, "stop", .none))) }
    buttons.append(button("position.down", icon: "chevron-down", command(tile, "setPosition", .number(0))))
    return .buttons(buttons)
  }

  private static func modes(_ tile: WatchTile, current: String?, options: [WatchTileModeOption]) -> WidgetControl {
    let chips = options.map { button("mode.\($0.value)", label: $0.label, command(tile, "setMode", .text($0.value))) }
    return .chips(chips, selected: current.flatMap { value in options.contains { $0.value == value } ? "mode.\(value)" : nil })
  }

  /// `minus`, the value, `plus`; none with no reported value: there is nothing to step from, and inert buttons would claim a
  /// control that does nothing.
  private static func stepper(_ tile: WatchTile, id: String, action: String, value: Double?, unit: String) -> [WidgetControl] {
    guard value != nil else { return [] }
    return [
      .stepper(
        minus: button("\(id).minus", icon: StepperIcons.minus, command(tile, action, .step(-1))),
        value: WatchControlMath.format(value, unit: unit),
        plus: button("\(id).plus", icon: StepperIcons.plus, command(tile, action, .step(1))))
    ]
  }

  // MARK: Offers

  /// True when the tile, as read now, still offers this command.
  public static func offers(tile: WatchTile, command: WidgetCommand) -> Bool { offer(tile: tile, command: command) != nil }

  /// The command checked against the tile: nil when it is no longer offered (a different device, a guard or a question that changed, a mode
  /// that left, a value out of range, a step with nothing to start from). A relative `step` is resolved here, against the
  /// value the tile reports now.
  public static func offer(tile: WatchTile, command: WidgetCommand) -> Offer? {
    guard command.ref == ref(tile), command.confirm == WidgetAsk.word(command.action, command.operand, on: tile) else { return nil }
    if let primary = tile.primary, tile.runnable, command.operand == .none {
      let guarded = tile.guarded || primary.needsConfirm
      if tile.isPrimaryPair(command.action) { return command.guarded == guarded ? Offer(value: nil) : nil }
    }
    guard tile.extrasRunnable, command.guarded == tile.guarded else { return nil }
    switch command.action {
    case "stop":
      guard command.operand == .none, tile.secondary.contains(where: { if case .position(_, true) = $0 { return true } else { return false } })
      else { return nil }
      return Offer(value: nil)
    case "setMode":
      guard case .text(let wanted) = command.operand else { return nil }
      for case .modes(_, let options) in tile.secondary where options.contains(where: { $0.value == wanted }) {
        return Offer(value: .text(wanted))
      }
      return nil
    case "setPosition":
      for case .position(let value, _) in tile.secondary {
        return number(command.operand, from: value, min: 0, max: 100, step: 1)
      }
      return nil
    case "setLevel":
      for case .level(let value, let step) in tile.secondary {
        return number(command.operand, from: value, min: 0, max: 100, step: Double(step))
      }
      return nil
    case "setSpeed":
      for case .speed(let value, let steps) in tile.secondary {
        return number(command.operand, from: value, min: 0, max: 100, step: steps.flatMap { $0 > 0 ? 100 / Double($0) : nil } ?? 10)
      }
      return nil
    case "setSetpoint":
      for case .setpoint(let value, _, let min, let max, let step) in tile.secondary {
        return number(command.operand, from: value, min: min, max: max, step: step)
      }
      return nil
    default: return nil
    }
  }

  private static func number(_ operand: WidgetOperand, from value: Double?, min: Double, max: Double, step: Double) -> Offer? {
    switch operand {
    case .number(let wanted):
      return wanted >= min && wanted <= max ? Offer(value: .number(wanted)) : nil
    case .step(let count):
      guard let value else { return nil }
      return Offer(value: .number(WatchControlMath.snap(value + Double(count) * step, min: min, max: max, step: step)))
    case .none, .text: return nil
    }
  }
}
