import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// A level's action buttons (planning#1417): equal widths in a row. A button shows icon + label when its slot is wide enough,
// else the icon alone (the label stays the accessibility label); only when even the icons do not fit does an action drop,
// by its design priority (`LevelFit`).

enum LevelActions {
  private static let iconWidth = WidgetScaleMetrics.icon(.xs)
  private static let inset = 2 * WidgetScaleMetrics.space(.s)
  private static let gap = WidgetScaleMetrics.space(LevelInterpreter.gap)

  /// The strip of `actions` in `room` points: nil when there is none left to draw. `equal` fills the room; otherwise each
  /// button keeps its natural width.
  static func strip(_ actions: [LevelAction], room: Double, _ metrics: LevelMetrics, equal: Bool = true) -> WidgetDraw? {
    let iconOnly = inset + iconWidth
    let kept = LevelFit.fit(actions.map { ($0, $0.meta) }, room: room, spacing: gap) { _ in iconOnly }
    guard !kept.isEmpty else { return nil }
    let slot = (room - gap * Double(kept.count - 1)) / Double(kept.count)
    let labelled = kept.allSatisfy { $0.label != nil && labelWidth($0) <= slot }
    let buttons = kept.map { button($0, labelled: labelled, grow: equal, height: metrics.buttonHeight) }
    return LevelDraw.row(buttons, space: LevelInterpreter.gap, align: .center, grow: equal)
  }

  private static func labelWidth(_ action: LevelAction) -> Double {
    inset + iconWidth + gap + LevelFit.textWidth(action.label ?? "", points: WidgetScaleMetrics.text(.label))
  }

  private static func button(_ action: LevelAction, labelled: Bool, grow: Bool, height: Double) -> WidgetDraw {
    var face = DrawBox()
    face.pad = .s
    face.fill = .neutralFill
    face.grow = grow
    face.height = height
    face.corner = .control
    if !labelled { face.accessibility = action.label }
    var children: [WidgetDraw] = [.spacer]
    if let key = LevelDraw.iconKey(action.icon) { children.append(.icon(key: key, size: .xs, ink: .foreground)) }
    if labelled, let label = action.label { children.append(LevelDraw.text(label, .label, .semibold)) }
    children.append(.spacer)
    let content = WidgetDraw.stack(axis: .row, space: LevelInterpreter.gap, align: .center, box: face, children: children)
    return .button(action.action, action.command, content)
  }
}
