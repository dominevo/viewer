import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The five cells (planning#1417). Each reads `LevelParts` (what the design says) and places it at a fixed size: content
// packed from the top, nothing stretched; the actions strip is pinned to the bottom padding. No device kind is read here; a missing piece is simply not drawn.
// The name takes up to two lines in the row, the small and the tap cell, and the icon sits in a tile coloured by `LevelLook`
// (planning#1422).

enum LevelRowCell {
  /// The side of the icon tile and the width of one icon-only button, in points (planning#1422).
  static let tileSide = 26.0
  static let buttonWidth = 28.0

  /// Two levels: the icon tile beside the name on up to two lines, then the state with the actions at its right, icon only.
  /// The foot is pinned to the bottom padding, with or without a button: the state sits at the same place in every row.
  static func draw(
    _ device: LevelDevice, _ parts: LevelParts, room: Double, height: Double?, look: LevelLook, _ metrics: LevelMetrics
  ) -> WidgetDraw {
    let head = LevelDraw.row([
      LevelDraw.tile(parts, side: tileSide, size: .label, look: look),
      LevelDraw.column([LevelDraw.name(device, lines: nameLines(height: height, metrics))]),
    ])
    let foot = Self.foot(parts, room: room, thermal: device.tile.isThermal)
    let buttons = LevelActions.icons(foot.actions, room: room, width: foot.width, metrics, lit: look.fill).buttons
    return LevelDraw.cell(
      [head, .spacer, LevelDraw.row([state(parts, text: foot.text, height: metrics.buttonHeight)] + buttons, space: LevelInterpreter.gap)], metrics)
  }

  /// How far the state word may be scaled down before something else gives way.
  static let stateScale = 0.85
  /// The narrowest an icon-only button gets when a row has more of them than fit at `buttonWidth` (a cover's open, stop and
  /// close beside its position stepper): its padding and its glyph, no more.
  static let narrowButtonWidth = 2 * WidgetScaleMetrics.space(.s) + WidgetScaleMetrics.icon(.xs)

  /// What the foot of a row draws: the state line, the actions beside it and how wide each of their buttons is.
  struct Foot {
    let text: String
    let actions: [LevelAction]
    let width: Double
  }

  /// The foot in `room` points. It gives way in this order until it fits, and never by an ellipsis:
  ///  1. the state, the value and the readings, with every control;
  ///  2. the readings and the value go (a screen reader still says them);
  ///  3. the state word is scaled a little (`stateScale`);
  ///  4. a tile with temperatures (`thermal`: a thermostat, a water heater) drops its primary and keeps its stepper; every other
  ///     tile keeps its primary;
  ///  5. the state word goes (still spoken; the icon tile tells on, off or unknown), and every control is back.
  /// A control is never dropped for the sake of a word. Controls that do not fit beside each other at `buttonWidth` are drawn
  /// narrower, down to `narrowButtonWidth`; only past that does one drop, by its design priority, never one marked `keep`.
  static func foot(_ parts: LevelParts, room: Double, thermal: Bool) -> Foot {
    let gap = WidgetScaleMetrics.space(LevelInterpreter.gap)
    func count(_ actions: [LevelAction]) -> Int { actions.reduce(0) { $0 + 1 + $1.companion.count } }
    func span(_ actions: [LevelAction], _ width: Double) -> Double { Double(count(actions)) * width + gap * Double(max(count(actions) - 1, 0)) }
    let wanted = parts.actions
    // The state's place stays at the left of the buttons even when it draws no word (it is what a screen reader reads), and it
    // takes one gap.
    let beside = room - gap
    guard wanted.isEmpty || span(wanted, buttonWidth) <= beside else {
      // More controls than the cell is wide: no room for a word either.
      let width = max(narrowButtonWidth, (beside - gap * Double(count(wanted) - 1)) / Double(count(wanted))).rounded(.down)
      let kept = LevelFit.fit(wanted.map { ($0, $0.meta) }, room: beside, spacing: gap) { span([$0], width) }
      return Foot(text: "", actions: kept, width: width)
    }
    let word = LevelFit.textWidth(parts.stateText, points: WidgetScaleMetrics.text(.label))
    let stepped = wanted.filter { !$0.primary }
    let withoutPrimary = thermal && stepped.count < wanted.count && stepped.contains { !$0.companion.isEmpty }
    for actions in withoutPrimary ? [wanted, stepped] : [wanted] {
      let free = actions.isEmpty ? room : room - span(actions, buttonWidth) - gap
      if word <= free { return Foot(text: subtitle(parts, room: free), actions: actions, width: buttonWidth) }
      if word * stateScale <= free { return Foot(text: parts.stateText, actions: actions, width: buttonWidth) }
    }
    return Foot(text: "", actions: wanted, width: buttonWidth)
  }

  /// Two lines for the name where the slot is tall enough for them above the foot; one in a slot that is not (the compact
  /// Medium of a narrow phone), where a second line would push the buttons out of the cell.
  static func nameLines(height: Double?, _ metrics: LevelMetrics) -> Int {
    guard let height else { return 2 }
    let two = 2 * LevelSmallCell.lineHeight(WidgetScaleMetrics.text(.title))
    let needed = 2 * WidgetScaleMetrics.space(metrics.pad) + max(tileSide, two) + WidgetScaleMetrics.space(LevelInterpreter.levelGap) + metrics.buttonHeight
    return needed <= height ? 2 : 1
  }

  /// The state line: `text` (what the foot kept of "state · value · reading", possibly nothing), and the whole of it for a
  /// screen reader. It is as tall as a button whether or not the row has one, so the state is at the same height in every row.
  /// The text may shrink before it would be cut: the widths it was fitted by are estimates.
  private static func state(_ parts: LevelParts, text: String, height: Double) -> WidgetDraw {
    var box = DrawBox()
    box.grow = true
    box.height = height
    box.accessibility = LevelDraw.spoken(parts)
    let shown: [WidgetDraw] = text.isEmpty ? [] : [.text(text, size: .label, weight: .regular, ink: .muted, lines: 1, shrink: true)]
    return .stack(axis: .row, space: .none, align: .center, box: box, children: shown)
  }

  /// "state · value · reading", the value then the readings dropped by priority when the line is too long.
  static func subtitle(_ parts: LevelParts, room: Double) -> String {
    let size = WidgetScaleMetrics.text(.label)
    let state: [(text: String, meta: WidgetNodeMeta)] = [(parts.stateText, WidgetNodeMeta(priority: nil, keep: true, slot: nil))]
    // The row's value follows the state, ahead of the readings, and goes first of the droppable ones only when it must.
    let value: [(text: String, meta: WidgetNodeMeta)] = parts.valueSlot.map { [($0, WidgetNodeMeta(priority: 0, keep: false, slot: nil))] } ?? []
    let pieces = (state + value + parts.segments).filter { !$0.text.isEmpty }
    let kept = LevelFit.fit(pieces.map { ($0.text, $0.meta) }, room: room, spacing: LevelFit.textWidth(" · ", points: size)) {
      LevelFit.textWidth($0, points: size)
    }
    return kept.joined(separator: " · ")
  }
}

enum LevelTapCell {
  static let tileSide = 24.0

  /// The compact cell: the icon tile ABOVE the centred name on up to two lines; the whole cell runs the primary, when the tile
  /// has one. The state is the tile alone (solid, ringed or dashed), so the cell says the name, the state and the value aloud.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, look: LevelLook, _ metrics: LevelMetrics) -> WidgetDraw {
    var box = DrawBox()
    box.pad = metrics.pad
    box.padX = .s
    box.fill = .cellFace
    box.corner = .cell
    box.grow = true
    box.stretch = true
    box.centredText = true
    box.accessibility = [device.name, LevelDraw.spoken(parts)].filter { !$0.isEmpty }.joined(separator: ", ")
    let cell = WidgetDraw.stack(
      axis: .column, space: .xs, align: .center, box: box,
      children: [LevelDraw.tile(parts, side: tileSide, size: .xs, look: look), LevelDraw.name(device, size: .label)])
    if let run = LevelData.primaryCommand(device.tile, slot: device.slot) { return .button(run.action, run.command, cell) }
    // An unknown state offers two directions and the cell is one target: it opens the device, where both are (planning#1465).
    guard device.tile.primary == nil, !device.tile.pair.isEmpty, !device.tile.primaryGated, case .device(let id) = device.tile.ref else { return cell }
    return .button(.deviceOpen, WidgetCommand(ref: .device(id), action: LevelData.openAction, slot: device.slot, choiceFrom: device.tile.choiceFrom), cell)
  }
}

enum LevelSmallCell {
  /// The icon tile, a large headline, the bold name on up to two lines, one state line, then the control: packed from the top.
  static func draw(
    _ device: LevelDevice, _ parts: LevelParts, room: Double, height: Double?, look: LevelLook, _ metrics: LevelMetrics
  ) -> WidgetDraw {
    let second = secondary(parts, room: room)
    let hasActions = !parts.actions.isEmpty
    let fit = nameFit(device.name, room: room, height: height, second: second != nil, actions: hasActions, metrics)
    var lines: [WidgetDraw] = [
      LevelDraw.tile(parts, side: LevelRowCell.tileSide, size: .label, look: look),
      WidgetDraw.text(parts.headline, size: .xl, weight: .semibold, ink: .foreground, lines: 1, shrink: false),
      LevelDraw.name(device, lines: fit.lines),
    ]
    if let second { lines.append(LevelDraw.text(second, .label, .regular, .muted)) }
    if let actions = LevelActions.strip(parts.actions, room: room, fit.metrics, lit: look.fill) { lines += [.spacer, actions] }
    return LevelDraw.cell(lines, fit.metrics)
  }

  /// The height of one line of text of `points`, as the system font sets it (a little over 1.19 of its size, rounded up).
  static func lineHeight(_ points: Double) -> Double { (points * 1.2).rounded(.up) + 0.5 }

  /// How many lines the name gets in a slot `height` points tall (planning#1422). A name that fits one line asks nothing. A name
  /// that wraps takes two where they fit; where they do not, the cell first gives up padding and button height (a text level
  /// is worth more), and only then does the name go back to one line.
  static func nameFit(
    _ name: String, room: Double, height: Double?, second: Bool, actions: Bool, _ metrics: LevelMetrics
  ) -> (lines: Int, metrics: LevelMetrics) {
    guard let height, LevelFit.textWidth(name, points: WidgetScaleMetrics.text(.title)) > room else { return (2, metrics) }
    func needed(_ lines: Int, _ metrics: LevelMetrics) -> Double {
      // The tile, the headline and the name, then the state line, then the spacer and the strip.
      let levels = 3 + (second ? 1 : 0) + (actions ? 2 : 0)
      return 2 * WidgetScaleMetrics.space(metrics.pad) + LevelRowCell.tileSide + lineHeight(WidgetScaleMetrics.text(.xl))
        + Double(lines) * lineHeight(WidgetScaleMetrics.text(.title)) + (second ? lineHeight(WidgetScaleMetrics.text(.label)) : 0)
        + (actions ? metrics.buttonHeight : 0) + Double(levels - 1) * WidgetScaleMetrics.space(LevelInterpreter.levelGap)
    }
    if needed(2, metrics) <= height { return (2, metrics) }
    let tight = LevelMetrics(tight: true)
    return needed(2, tight) <= height ? (2, tight) : (1, metrics)
  }

  /// The state when the headline is the value; else the readings the design gives (the level, with its unit), dropped by
  /// priority when the line is too long. A reading that read nothing is not there, and nor is its separator.
  private static func secondary(_ parts: LevelParts, room: Double) -> String? {
    if parts.hasValueHeadline { return parts.stateText.isEmpty ? nil : parts.stateText }
    let size = WidgetScaleMetrics.text(.label)
    let kept = LevelFit.fit(parts.segments.map { ($0.text, $0.meta) }, room: room, spacing: LevelFit.textWidth(" · ", points: size)) {
      LevelFit.textWidth($0, points: size)
    }
    return kept.isEmpty ? nil : kept.joined(separator: " · ")
  }
}

enum LevelMediumCell {
  /// The header, the extras (full only) and the group boxes in three columns.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, cell: LevelCell, room: Double, look: LevelLook, _ metrics: LevelMetrics) -> WidgetDraw {
    var children = [header(device, parts, room: room, look: look, metrics)]
    if cell == .mediumFull { for extra in parts.extras {
      // A slider with no value read never reaches here (the interpreter draws none); a stepper whose action is not a row button
      // draws as the compact strip, any other control as the generic one.
      guard let stepper = extra.stepper else { children.append(extra.draw); continue }
      if let drawn = LevelActions.stepper(stepper, value: extra.stepperValue, metrics) { children.append(drawn) }
    } }
    children += boxes(parts.groups, limit: cell.groupBoxes, detailed: cell == .mediumFull)
    // The blocks of a cell that carries a stepper breathe like the grid's (8 pt); a cell with only a header and boxes has no
    // room for it in its slot (the station's M is 2 pt over at 390), so it keeps the cell gap.
    let blocks = cell == .mediumFull && !parts.extras.isEmpty
    return LevelDraw.cell(children, metrics, space: blocks ? .m : LevelInterpreter.levelGap)
  }

  private static func header(_ device: LevelDevice, _ parts: LevelParts, room: Double, look: LevelLook, _ metrics: LevelMetrics) -> WidgetDraw {
    let name = WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false)
    var titles = [name]
    if !parts.stateText.isEmpty { titles.append(LevelDraw.text(parts.stateText, .label, .regular, .muted)) }
    var items = [LevelDraw.tile(parts, side: LevelRowCell.tileSide, size: .label, look: look), LevelDraw.column(titles)]
    if parts.hasValueHeadline { items.append(LevelDraw.text(parts.headline, .xl, .semibold)) }
    if let actions = LevelActions.strip(parts.actions, room: room / 2, metrics, equal: false, lit: look.fill) { items.append(actions) }
    return LevelDraw.row(items)
  }

  private static func boxes(_ groups: [LevelGroup], limit: Int, detailed: Bool) -> [WidgetDraw] {
    let shown = Array(groups.prefix(limit))
    return stride(from: 0, to: shown.count, by: LevelCell.groupColumns).map { start in
      let chunk = shown[start..<min(start + LevelCell.groupColumns, shown.count)]
      return LevelDraw.row(chunk.map { box($0, detailed: detailed) }, space: LevelInterpreter.gap, align: .start, grow: true)
    }
  }

  /// One group: its label, the main reading, and (full only) a second reading as "label value".
  private static func box(_ group: LevelGroup, detailed: Bool) -> WidgetDraw {
    var lines: [WidgetDraw] = []
    if let label = group.label ?? group.readings.first?.label { lines.append(LevelDraw.text(label, .xs, .regular, .muted)) }
    lines.append(LevelDraw.text(group.readings.first?.text ?? WidgetFormatter.dash, .s, .semibold))
    if detailed, group.readings.count > 1 {
      let second = group.readings[1]
      lines.append(LevelDraw.text([second.label, second.text].compactMap { $0 }.joined(separator: " "), .xs, .regular, .muted))
    }
    var face = DrawBox()
    face.pad = .xs
    face.padX = .s
    face.fill = .neutralFill
    face.grow = true
    face.corner = .control
    return .stack(axis: .column, space: .none, align: .start, box: face, children: lines)
  }
}
