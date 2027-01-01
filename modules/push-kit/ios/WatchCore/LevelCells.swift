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
    _ device: LevelDevice, _ parts: LevelParts, room: Double, height: Double?, look: LevelLook, style: LevelRowStyle, _ metrics: LevelMetrics
  ) -> WidgetDraw {
    let even = style == .standard ? nil : height.map { Self.even(height: $0, metrics) }
    let lines = even.map { $0.head >= twoNameLines ? 2 : 1 } ?? nameLines(height: height, metrics)
    let head = LevelDraw.row([
      LevelDraw.tile(parts, side: tileSide, size: .label, look: look), LevelDraw.column([LevelDraw.name(device, lines: lines)]),
    ], height: even?.head)
    let foot = Self.foot(
      parts, room: room, thermal: device.tile.isThermal, on: isOn(device.tile.state), stateOnly: style == .narrow, chosen: device.chosenValue)
    let buttons = LevelActions.icons(foot.actions, room: room, width: foot.width, metrics, lit: look.fill).buttons
    let last = LevelDraw.row([state(parts, text: foot.text, height: metrics.buttonHeight)] + buttons, space: LevelInterpreter.gap)
    guard let even else { return LevelDraw.cell([head, .spacer, last], metrics) }
    return LevelDraw.cell([head, .spacer, last, LevelDraw.row([], height: even.bottom)], metrics, space: .none)
  }

  /// How far the state word may be scaled down before it gives way.
  static let stateScale = 0.85
  /// The narrowest an icon-only button gets when a row's kept controls do not fit beside each other at `buttonWidth`: its
  /// padding and its glyph, no more.
  static let narrowButtonWidth = 2 * WidgetScaleMetrics.space(.s) + WidgetScaleMetrics.icon(.xs)

  /// What the foot of a row draws: the state line, the actions beside it and how wide each of their buttons is.
  struct Foot {
    let text: String
    let actions: [LevelAction]
    let width: Double
  }

  /// The room a thermal row keeps for its state word beside its primary and its stepper, in points: about thirteen letters at
  /// the label size. A constant, never the word itself, so the row draws the same controls in every language. It parts the
  /// two rows the widgets draw: a grid cell (about 137 pt inside its padding) has no such room, a list row (about 300) has.
  static let stateReserve = 80.0

  /// The foot in `room` points (planning#1422). WHICH controls it draws is decided by the room and by the tile's own facts,
  /// never by the length of a word, a name or a language, so a row looks the same whatever its state is called:
  ///  - a tile with temperatures (`thermal`: a thermostat, a water heater) whose primary and stepper do not leave
  ///    `stateReserve` beside them draws one of the two: the stepper when the device is on (the row is for setting the
  ///    temperature), the primary when it is off (the button that turns it on is the one it needs). `on` nil is a state that
  ///    is not known: nothing is taken away. A row with the room draws both;
  ///  - the controls the design marks droppable (a stepper, by its `priority`) go when the kept ones leave them no room at
  ///    `buttonWidth`: a cover is open, stop and close, and its position stays in the larger cells and on the device page;
  ///  - kept controls that still do not fit beside each other are drawn narrower, down to `narrowButtonWidth`, all of them.
  /// What is left beside them is the state line, which then gives way to the room, never by an ellipsis: the readings and the
  /// value go first, the state word is scaled a little (`stateScale`), and last the word goes. A control is never dropped for a
  /// word, and a screen reader is told the whole line whatever is drawn, the value of a control that is not drawn included.
  ///
  /// `stateOnly` is the narrow row of the Devices grid: beside its controls the state word stands alone at every width, so a phone a
  /// few points wider does not grow a reading the others lack. A tile with no controls (a weather station, a sensor) has the whole
  /// line for its reading and keeps it when it fits; one with no state word says its reading. `chosen` is the value the person
  /// picked for the cell ("Values shown", planning#1640): beside the controls of a narrow row it stands where the state word
  /// would, since that row draws no value and the cell was asked for one. nil draws the row as it always was.
  static func foot(_ parts: LevelParts, room: Double, thermal: Bool, on: Bool?, stateOnly: Bool = false, chosen: String? = nil) -> Foot {
    let gap = WidgetScaleMetrics.space(LevelInterpreter.gap)
    func count(_ actions: [LevelAction]) -> Int { actions.reduce(0) { $0 + 1 + $1.companion.count } }
    func span(_ actions: [LevelAction], _ width: Double) -> Double { Double(count(actions)) * width + gap * Double(max(count(actions) - 1, 0)) }
    let wanted = thermal ? Self.thermal(parts.actions, on: on, fits: { span($0, buttonWidth) + gap + stateReserve <= room }) : parts.actions
    // The state's place stays at the left of the buttons even when it draws no word (it is what a screen reader reads), and it
    // takes one gap.
    let beside = room - gap
    let actions = LevelFit.fit(wanted.map { ($0, $0.meta) }, room: beside, spacing: gap) { span([$0], buttonWidth) }
    guard actions.isEmpty || span(actions, buttonWidth) <= beside else {
      let width = max(narrowButtonWidth, (beside - gap * Double(count(actions) - 1)) / Double(count(actions))).rounded(.down)
      return Foot(text: "", actions: actions, width: width)
    }
    let free = actions.isEmpty ? room : beside - span(actions, buttonWidth)
    if stateOnly, !parts.actions.isEmpty, let chosen, LevelFit.textWidth(chosen, points: WidgetScaleMetrics.text(.label)) <= free {
      return Foot(text: chosen, actions: actions, width: buttonWidth)
    }
    let word = LevelFit.textWidth(parts.stateText, points: WidgetScaleMetrics.text(.label))
    let line = stateOnly && !parts.actions.isEmpty && !parts.stateText.isEmpty ? parts.stateText : subtitle(parts, room: free)
    let text = word <= free ? line : word * stateScale <= free ? parts.stateText : ""
    return Foot(text: text, actions: actions, width: buttonWidth)
  }

  /// Whether a thermal tile is on, by its state; nil when that is not known. Only `off` is off: `idle` is on and waiting at its
  /// target, and the hub sends that one not lit (planning#1639), so `lit` does not answer this.
  static func isOn(_ state: String) -> Bool? {
    switch state {
    case "", GlyphRule.unknownState, GlyphRule.offlineState: return nil
    default: return state != GlyphRule.offState
    }
  }

  /// The controls of a thermal row: all of them when they fit with the reserve (`fits`), or when the tile has no primary beside
  /// a stepper to choose between; else the stepper for a device that is on, the primary for one that is off.
  private static func thermal(_ actions: [LevelAction], on: Bool?, fits: ([LevelAction]) -> Bool) -> [LevelAction] {
    let hasBoth = actions.contains(where: \.primary) && actions.contains { !$0.primary && !$0.companion.isEmpty }
    guard hasBoth, let on, !fits(actions) else { return actions }
    return actions.filter { on ? !$0.primary : $0.companion.isEmpty }
  }

  /// The height of two lines of the name.
  private static let twoNameLines = 2 * LevelSmallCell.lineHeight(WidgetScaleMetrics.text(.title))

  /// The least room between the two levels of a Devices grid row; the name's own line leaves some more above the buttons.
  private static let evenGap = 1.0

  /// How a row of the Devices grid or of a saved grid shares a slot `height` points tall (planning#1572): `head` is the height the icon tile and the name are
  /// centred in, `bottom` the room under the buttons beyond the cell's padding. The icon is as far from the top edge as the buttons
  /// are from the bottom one, up to the distance both have from the sides, and at the same height whether the name takes one line or
  /// two. A slot a hair too short for two lines gives them up to a point of that evenness rather than cut the name.
  static func even(height: Double, _ metrics: LevelMetrics) -> (head: Double, bottom: Double) {
    let pad = WidgetScaleMetrics.space(metrics.pad)
    let room = height - 2 * pad - metrics.buttonHeight - evenGap
    let margin = max(0, min((room - tileSide) / 3, WidgetScaleMetrics.space(LevelInterpreter.padX) - pad))
    let head = tileSide + 2 * margin
    let left = room - twoNameLines
    guard head < twoNameLines, left >= (twoNameLines - tileSide) / 2 - 1 else { return (head, margin) }
    return (twoNameLines, left)
  }

  /// Two lines for the name where the slot is tall enough for them above the foot; one in a slot that is not (the compact
  /// Medium of a narrow phone), where a second line would push the buttons out of the cell.
  static func nameLines(height: Double?, _ metrics: LevelMetrics) -> Int {
    guard let height else { return 2 }
    let needed = 2 * WidgetScaleMetrics.space(metrics.pad) + max(tileSide, twoNameLines) + WidgetScaleMetrics.space(LevelInterpreter.levelGap) + metrics.buttonHeight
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
  /// A value the person chose for the cell ("Values shown", planning#1640) takes the name's second line: the cell was asked for
  /// it, and the icons of a row of cells stay level.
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
      children: [LevelDraw.tile(parts, side: tileSide, size: .xs, look: look)] + words(device))
    if let run = LevelData.primaryCommand(device.tile, slot: device.slot) { return .button(run.action, run.command.valuing(device.ownValue), cell) }
    // An unknown state offers two directions and the cell is one target: it opens the device, where both are (planning#1465).
    guard device.tile.primary == nil, !device.tile.pair.isEmpty, !device.tile.primaryGated, case .device(let id) = device.tile.ref else { return cell }
    return .button(.deviceOpen, WidgetCommand(ref: .device(id), action: LevelData.openAction, slot: device.slot, choiceFrom: device.tile.choiceFrom), cell)
  }
}

extension LevelTapCell {
  /// The name on two lines; on one above the chosen value when the cell has one.
  static func words(_ device: LevelDevice) -> [WidgetDraw] {
    guard let chosen = device.chosenValue else { return [LevelDraw.name(device, size: .label)] }
    return [
      LevelDraw.name(device, size: .label, lines: 1), .text(chosen, size: .label, weight: .regular, ink: .muted, lines: 1, shrink: true),
    ]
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
    // The strip of a saved grid is one row tall beside rows that keep both edges free: what its slot has to spare goes above and
    // below its content in equal parts.
    if cell == .mediumStrip { return LevelDraw.cell([.spacer, LevelDraw.column(children, space: LevelInterpreter.levelGap), .spacer], metrics, space: .none) }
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
