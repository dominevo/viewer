import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The five cells (planning#1417). Each reads `LevelParts` (what the design says) and places it at a fixed size: content
// packed from the top, nothing stretched. No device kind is read here; a missing piece is simply not drawn.

enum LevelRowCell {
  /// Always two levels: icon, name and "state · value", then the actions in equal widths.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, room: Double, tone: DrawInk) -> WidgetDraw {
    let slot = parts.valueSlot.map { LevelDraw.text($0, .title, .semibold) }
    let used = WidgetScaleMetrics.icon(.title) + 2 * WidgetScaleMetrics.space(.m)
      + (parts.valueSlot.map { LevelFit.textWidth($0, points: WidgetScaleMetrics.text(.title)) } ?? 0)
    let head = LevelDraw.row(
      [LevelDraw.icon(parts, size: .title, tone: tone), titles(device, parts, room: room - used)] + (slot.map { [$0] } ?? []))
    var levels = [head]
    if let actions = LevelActions.strip(parts.actions, room: room) { levels.append(actions) }
    return LevelDraw.cell(levels)
  }

  private static func titles(_ device: LevelDevice, _ parts: LevelParts, room: Double) -> WidgetDraw {
    let name = WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false)
    return LevelDraw.column([name, LevelDraw.text(subtitle(parts, room: room), .label, .regular, .muted)])
  }

  /// "state · reading · reading", the readings dropped by priority when the line is too long.
  static func subtitle(_ parts: LevelParts, room: Double) -> String {
    let size = WidgetScaleMetrics.text(.label)
    let state: [(text: String, meta: WidgetNodeMeta)] = [(parts.stateText, WidgetNodeMeta(priority: nil, keep: true, slot: nil))]
    let pieces = (state + parts.segments).filter { !$0.text.isEmpty }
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
  static func draw(_ device: LevelDevice, _ parts: LevelParts, room: Double, tone: DrawInk) -> WidgetDraw {
    var lines: [WidgetDraw] = [
      LevelDraw.icon(parts, size: .title, tone: tone),
      WidgetDraw.text(parts.headline, size: .xl, weight: .semibold, ink: .foreground, lines: 1, shrink: false),
      WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false),
    ]
    if let second = secondary(parts) { lines.append(LevelDraw.text(second, .label, .regular, .muted)) }
    if let actions = LevelActions.strip(parts.actions, room: room) { lines.append(actions) }
    return LevelDraw.cell(lines)
  }

  /// The state when the headline is the value; else the first reading the design gives.
  private static func secondary(_ parts: LevelParts) -> String? {
    if parts.hasValueHeadline { return parts.stateText.isEmpty ? nil : parts.stateText }
    guard let reading = parts.groups.lazy.compactMap({ $0.readings.first(where: \.isKnown) }).first else { return nil }
    return [reading.label, reading.text].compactMap { $0 }.joined(separator: " ")
  }
}

enum LevelMediumCell {
  /// The header, the extras (full only) and the group boxes in three columns.
  static func draw(_ device: LevelDevice, _ parts: LevelParts, cell: LevelCell, room: Double, tone: DrawInk) -> WidgetDraw {
    var children = [header(device, parts, room: room, tone: tone)]
    if cell == .mediumFull { children += parts.extras.map(\.draw) }
    children += boxes(parts.groups, limit: cell.groupBoxes, detailed: cell == .mediumFull)
    return LevelDraw.cell(children)
  }

  private static func header(_ device: LevelDevice, _ parts: LevelParts, room: Double, tone: DrawInk) -> WidgetDraw {
    let name = WidgetDraw.text(device.name, size: .title, weight: .semibold, ink: .foreground, lines: 1, shrink: false)
    var titles = [name]
    if parts.hasValueHeadline, !parts.stateText.isEmpty { titles.append(LevelDraw.text(parts.stateText, .label, .regular, .muted)) }
    var items = [LevelDraw.icon(parts, size: .title, tone: tone), LevelDraw.column(titles)]
    if parts.hasValueHeadline { items.append(LevelDraw.text(parts.headline, .xl, .semibold)) }
    if let actions = LevelActions.strip(parts.actions, room: room / 2, equal: false) { items.append(actions) }
    return LevelDraw.row(items)
  }

  // planning#1417: the M tree carries one group only, so the groups come from the L tree until the hub's M tree carries them.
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
    face.stretch = true
    return .stack(axis: .column, space: .none, align: .start, box: face, children: lines)
  }
}
