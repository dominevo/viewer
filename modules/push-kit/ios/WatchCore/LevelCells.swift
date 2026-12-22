import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The five cells (planning#1417). Each reads `LevelParts` (what the design says) and places it at a fixed size: content
// packed from the top, nothing stretched; the actions strip is pinned to the bottom padding. No device kind is read here; a missing piece is simply not drawn.

enum LevelRowCell {
  /// Always two levels: icon, name and "state · value", then the actions in equal widths.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, room: Double, tone: DrawInk, _ metrics: LevelMetrics) -> WidgetDraw {
    let used = WidgetScaleMetrics.icon(.title) + WidgetScaleMetrics.space(.m)
    let head = LevelDraw.row([LevelDraw.icon(parts, size: .title, tone: tone), titles(device, parts, room: room - used)])
    var levels = [head]
    if let actions = LevelActions.strip(parts.actions, room: room, metrics) { levels += [.spacer, actions] }
    return LevelDraw.cell(levels, metrics)
  }

  private static func titles(_ device: LevelDevice, _ parts: LevelParts, room: Double) -> WidgetDraw {
    let name = WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false)
    return LevelDraw.column([name, LevelDraw.text(subtitle(parts, room: room), .label, .regular, .muted)])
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
  /// The compact cell: the icon ABOVE a centred name; the whole cell runs the primary, when the tile has one.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, tone: DrawInk) -> WidgetDraw {
    let name = WidgetDraw.text(device.name, size: .label, weight: .semibold, ink: .foreground, lines: 1, shrink: false)
    var box = DrawBox()
    box.pad = .s
    box.padX = .s
    box.fill = .cellFace
    box.corner = .cell
    box.grow = true
    box.stretch = true
    let cell = WidgetDraw.stack(
      axis: .column, space: .xs, align: .center, box: box, children: [LevelDraw.icon(parts, size: .m, tone: tone), name])
    guard let run = LevelData.primaryCommand(device.tile, slot: device.slot) else { return cell }
    return .button(run.action, run.command, cell)
  }
}

enum LevelSmallCell {
  /// Icon, a large headline, the bold name, one state line, then the control: packed from the top.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, room: Double, tone: DrawInk, _ metrics: LevelMetrics) -> WidgetDraw {
    var lines: [WidgetDraw] = [
      LevelDraw.icon(parts, size: .title, tone: tone),
      WidgetDraw.text(parts.headline, size: .xl, weight: .semibold, ink: .foreground, lines: 1, shrink: false),
      WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false),
    ]
    if let second = secondary(parts, room: room) { lines.append(LevelDraw.text(second, .label, .regular, .muted)) }
    if let actions = LevelActions.strip(parts.actions, room: room, metrics) { lines += [.spacer, actions] }
    return LevelDraw.cell(lines, metrics)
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
  static func draw(_ device: LevelDevice, _ parts: LevelParts, cell: LevelCell, room: Double, tone: DrawInk, _ metrics: LevelMetrics) -> WidgetDraw {
    var children = [header(device, parts, room: room, tone: tone, metrics)]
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

  private static func header(_ device: LevelDevice, _ parts: LevelParts, room: Double, tone: DrawInk, _ metrics: LevelMetrics) -> WidgetDraw {
    let name = WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false)
    var titles = [name]
    if !parts.stateText.isEmpty { titles.append(LevelDraw.text(parts.stateText, .label, .regular, .muted)) }
    var items = [LevelDraw.icon(parts, size: .title, tone: tone), LevelDraw.column(titles)]
    if parts.hasValueHeadline { items.append(LevelDraw.text(parts.headline, .xl, .semibold)) }
    if let actions = LevelActions.strip(parts.actions, room: room / 2, metrics, equal: false) { items.append(actions) }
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
