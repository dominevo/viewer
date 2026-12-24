import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// A level's action buttons (planning#1417): equal widths in a row. A button shows icon + label when its slot is wide enough,
// else the icon alone (the label stays the accessibility label); only when even the icons do not fit does an action drop,
// by its design priority (`LevelFit`). A row's buttons are always icon only, beside its state, at the width the row's foot
// gives them (`icons`; `LevelRowCell.foot` chooses which are drawn and narrows them when they would not fit), and the tile's primary is filled with the tile's tone when the hub says the tile is lit (planning#1422).

enum LevelActions {
  private static let iconWidth = WidgetScaleMetrics.icon(.xs)
  private static let inset = 2 * WidgetScaleMetrics.space(.s)
  private static let gap = WidgetScaleMetrics.space(LevelInterpreter.gap)

  /// The strip of `actions` in `room` points: nil when there is none left to draw. `equal` fills the room; otherwise each
  /// button keeps its natural width.
  ///
  /// `lit` is the role a lit tile fills its primary with (planning#1422); every other button keeps the neutral fill.
  static func strip(
    _ actions: [LevelAction], room: Double, _ metrics: LevelMetrics, equal: Bool = true, lit: PaletteRole? = nil
  ) -> WidgetDraw? {
    let iconOnly = inset + iconWidth
    let kept = LevelFit.fit(actions.map { ($0, $0.meta) }, room: room, spacing: gap) { $0.companion.isEmpty ? iconOnly : 2 * iconOnly + gap }
    guard !kept.isEmpty else { return nil }
    let steppers = kept.filter { !$0.companion.isEmpty }.count
    // The stepper's two buttons keep their icon width; the other actions share what is left.
    let slot = (room - gap * Double(kept.count - 1) - Double(steppers) * (2 * iconOnly + gap)) / Double(max(kept.count - steppers, 1))
    let plain = kept.filter { $0.companion.isEmpty }
    let labelled = plain.allSatisfy { $0.label != nil && labelWidth($0) <= slot }
    let buttons = kept.flatMap { action -> [WidgetDraw] in
      guard let plus = action.companion.first else {
        return [button(action, labelled: labelled, grow: equal, height: metrics.buttonHeight, lit: lit)]
      }
      return [action, plus].map { button($0, labelled: false, grow: false, height: metrics.buttonHeight, width: iconOnly) }
    }
    return LevelDraw.row(buttons, space: LevelInterpreter.gap, align: .center, grow: equal)
  }

  /// The buttons of a row cell: icon only, each `width` points wide (a stepper is two of them), beside the state. Which
  /// actions and how wide is the foot's decision (`LevelRowCell.foot`); the fit here only holds the line at `room`. The label
  /// stays what a screen reader says.
  static func icons(
    _ actions: [LevelAction], room: Double, width: Double, _ metrics: LevelMetrics, lit: PaletteRole?
  ) -> (buttons: [WidgetDraw], width: Double) {
    let kept = LevelFit.fit(actions.map { ($0, $0.meta) }, room: room, spacing: gap) { $0.companion.isEmpty ? width : 2 * width + gap }
    let buttons = kept.flatMap { [$0] + $0.companion }.map {
      button($0, labelled: false, grow: false, height: metrics.buttonHeight, width: width, lit: lit)
    }
    return (buttons, Double(buttons.count) * width + gap * Double(max(buttons.count - 1, 0)))
  }

  /// A detail stepper: `-`, the value it reads with its unit, `+`. No value read draws nothing: there is
  /// nothing to step from, and inert buttons would claim a control that does nothing.
  static func stepper(_ action: LevelAction, value: String?, _ metrics: LevelMetrics) -> WidgetDraw? {
    guard let plus = action.companion.first, let value else { return nil }
    let iconOnly = inset + iconWidth
    let minusButton = button(action, labelled: false, grow: false, height: metrics.buttonHeight, width: iconOnly)
    let plusButton = button(plus, labelled: false, grow: false, height: metrics.buttonHeight, width: iconOnly)
    return LevelDraw.row([minusButton, LevelDraw.text(value, .label, .semibold), plusButton], space: .m, align: .center)
  }

  private static func labelWidth(_ action: LevelAction) -> Double {
    inset + iconWidth + gap + LevelFit.textWidth(action.label ?? "", points: WidgetScaleMetrics.text(.label))
  }

  private static func button(
    _ action: LevelAction, labelled: Bool, grow: Bool, height: Double, width: Double? = nil, lit: PaletteRole? = nil
  ) -> WidgetDraw {
    // The primary of a lit tile is solid in the tile's tone, with the ink the palette pairs with that fill.
    let role = action.primary ? lit : nil
    let ink: DrawInk = role.map { .onFill($0, muted: false) } ?? .foreground
    var face = DrawBox()
    face.width = width
    face.pad = .s
    face.fill = role.map(DrawInk.fill) ?? .neutralFill
    face.grow = grow
    face.height = height
    face.corner = .control
    if !labelled { face.accessibility = action.label }
    face.dim = action.command == nil && action.action == .deviceRun
    var children: [WidgetDraw] = [.spacer]
    if let key = LevelDraw.iconKey(action.icon) { children.append(.icon(key: key, size: .xs, ink: ink)) }
    if labelled, let label = action.label { children.append(LevelDraw.text(label, .label, .semibold, ink)) }
    children.append(.spacer)
    let content = WidgetDraw.stack(axis: .row, space: labelled ? LevelInterpreter.gap : .none, align: .center, box: face, children: children)
    return .button(action.action, action.command, content)
  }
}
