import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

// What a level design says, read off its trees by STRUCTURE, never by device kind (planning#1417): the icon and the name,
// the headline, the actions (the buttons of a tree), the extras (its controls) and the groups (its prioritised readings).
// Every piece is already resolved against the device's data, so the layout below only places and fits.

struct LevelReading: Equatable {
  /// The reading's own label inside a group ("Gust"); nil for the one reading of a group that has a single one.
  let label: String?
  let text: String
  /// The read gave nothing: a box draws the dash, a subtitle leaves it out.
  let isKnown: Bool
}

struct LevelGroup: Equatable {
  let label: String?
  let readings: [LevelReading]
  let meta: WidgetNodeMeta
}

struct LevelAction {
  let meta: WidgetNodeMeta
  let action: WidgetAction
  let command: WidgetCommand?
  let icon: WidgetDraw?
  let label: String?
  /// The `+` of a stepper whose `-` this is (empty for every other action): the two draw as one unit and drop together.
  var companion: [LevelAction] = []
  /// The tile's primary action (planning#1422): the one button a lit tile fills with its tone.
  var primary = false
}

struct LevelParts {
  let icon: WidgetDraw?
  let headline: String
  /// The state in words; the secondary line when the headline is the value.
  let stateText: String
  let hasValueHeadline: Bool
  /// The readings of the Row's state line (after the state itself), each with its priority.
  let segments: [(text: String, meta: WidgetNodeMeta)]
  /// The Row's value slot, drawn at the end of its first level.
  let valueSlot: String?
  let actions: [LevelAction]
  /// `stepper` is set for a slider: the cell draws it as the compact `-` / `+` strip, never as the generic wide control.
  let extras: [(draw: WidgetDraw, meta: WidgetNodeMeta, stepper: LevelAction?, stepperValue: String?)]
  let groups: [LevelGroup]
}

extension WidgetNode {
  /// The children of a container; none for a leaf.
  var childNodes: [WidgetNode] {
    switch untagged {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children
    default: return []
    }
  }

  /// Every node of the tree, parent first, each with its own meta. A button's child is not walked: it is the button's face.
  var tagged: [(node: WidgetNode, meta: WidgetNodeMeta)] { [(untagged, meta)] + childNodes.flatMap(\.tagged) }

  var walk: [WidgetNode] { tagged.map(\.node) }

  func contains(bind wanted: String) -> Bool {
    walk.contains { node in
      switch node {
      case .text(_, let bind, _), .icon(_, let bind, _, _): return bind == wanted
      default: return false
      }
    }
  }

  /// The tree a level reads: every box whose `showIf` flag is not true (or reads nothing) is gone with everything in it. The rule
  /// is the generic tree's own (`WidgetInterpreter.shown`), asked of the same data, so a level and a generic tree never disagree.
  /// A hidden root is no tree. A button's face is not walked: it is the button's, and carries no gate.
  func visible(_ interpreter: WidgetInterpreter) -> WidgetNode? {
    guard interpreter.shown(self, item: nil) else { return nil }
    func keep(_ children: [WidgetNode]) -> [WidgetNode] { children.compactMap { $0.visible(interpreter) } }
    switch self {
    case .tagged(let meta, let inner): return inner.visible(interpreter).map { .tagged(meta, $0) }
    case .stack(let axis, let space, let align, let box, let children):
      return .stack(axis: axis, space: space, align: align, box: box, children: keep(children))
    case .grid(let cols, let space, let box, let children): return .grid(cols: cols, space: space, box: box, children: keep(children))
    default: return self
    }
  }

  /// The `showIf` flag of a container, when it has one.
  var gate: String? {
    switch untagged {
    case .stack(_, _, _, let box, _), .grid(_, _, let box, _): return box.showIf
    default: return nil
    }
  }

  var literalText: String? {
    if case .text(let text?, _, _) = untagged { return text }
    return nil
  }
}

extension LevelParts {
  static func read(_ device: LevelDevice, cell: LevelCell, interpreter: WidgetInterpreter) -> LevelParts {
    let tree = device.design.tree(for: cell.tree).flatMap { $0.visible(interpreter) }
    let hasValue = tree?.contains(bind: "tile.value") ?? false
    let tile = device.tile
    return LevelParts(
      icon: tree?.walk.first { if case .icon(_, "tile.icon"?, _, _) = $0 { return true } else { return false } }.map {
        interpreter.resolve($0, item: nil)
      },
      headline: hasValue ? (tile.value ?? tile.stateText) : tile.stateText, stateText: tile.stateText, hasValueHeadline: hasValue,
      segments: segments(tree, interpreter), valueSlot: valueSlot(tree, tile),
      actions: tree.map { actions($0, device, interpreter, stepper: cell == .small || cell == .row) } ?? [],
      extras: (tree?.childNodes ?? []).compactMap { node in
        guard isExtra(node) else { return nil }
        let draw = interpreter.resolve(node, item: nil)
        // A controls node with nothing left to draw (an unread slider was its only control) is not an extra.
        if case .controls(let drawn, _, _, _) = draw, drawn.isEmpty { return nil }
        return (draw, node.meta, stepperAction(draw, node.meta, tile), stepperValue(draw))
      },
      groups: (tree?.childNodes ?? []).compactMap { group($0, device, interpreter) }.sorted { ($0.meta.priority ?? 0) < ($1.meta.priority ?? 0) })
  }

  /// A root child of an M tree that is neither the header nor a group: a controls node, a detail row's toggle (the control's
  /// name, a spacer and its on / off pair), or a column of such rows (a fan's oscillation axes, whose groups come and go by `showIf`).
  private static func isExtra(_ node: WidgetNode) -> Bool {
    switch node.untagged {
    case .controls: return true
    case .stack(.row, _, _, _, _): return node.walk.contains { if case .controls = $0 { return true } else { return false } }
    // A column is an extra only when it holds controls AND a box gated by `showIf` (a fan's oscillation axes, whose groups come
    // and go with the tile). Any other column with controls in it keeps the layout it had.
    case .stack(.column, _, _, _, _):
      let walked = node.walk
      return walked.contains { if case .controls = $0 { return true } else { return false } }
        && walked.contains { $0.gate != nil }
    default: return false
    }
  }

  /// The readings after the state on the Row's state line: the `value` leaves of the node that fills the `state` slot.
  private static func segments(_ tree: WidgetNode?, _ interpreter: WidgetInterpreter) -> [(text: String, meta: WidgetNodeMeta)] {
    // The Row keeps its readings in the node of the `state` slot; a Small tree has them as root children.
    let line = tree?.childNodes.lazy.flatMap({ [$0] + $0.childNodes }).first(where: { $0.meta.slot == .state }) ?? tree
    return (line?.childNodes ?? []).compactMap { node in
      guard case .value = node.untagged, let text = plain(interpreter.resolve(node, item: nil)), text != WidgetFormatter.dash else { return nil }
      return (text, node.meta)
    }
  }

  private static func valueSlot(_ tree: WidgetNode?, _ tile: WatchTile) -> String? {
    guard tree?.tagged.contains(where: { $0.meta.slot == .value }) == true else { return nil }
    return tile.value
  }

  /// The buttons of a tree, in order. The tile's primary is one button bound to `tile.primary`: it runs through the existing
  /// intent, or opens the device (`LevelData.primaryCommand`); a tile with none draws no button. Any other button reads its
  /// command from `commands.<id>`; one the data has no command for stays inert.
  private static func actions(_ tree: WidgetNode, _ device: LevelDevice, _ interpreter: WidgetInterpreter, stepper: Bool) -> [LevelAction] {
    let tile = device.tile
    return tree.tagged.flatMap { node, meta -> [LevelAction] in
      if stepper, case .controls = node { return stepperAction(interpreter.resolve(node, item: nil), meta, tile).map { [$0] } ?? [] }
      guard case .button(_, let bind, let child) = node else { return [] }
      let face = interpreter.resolve(child, item: nil)
      let parts = face.faceParts
      if bind == "tile.primary" {
        guard let run = LevelData.primaryCommand(tile, slot: device.slot) else { return pair(tile, meta, slot: device.slot, ownValue: device.ownValue) }
        return [LevelAction(meta: meta, action: run.action, command: run.command.valuing(device.ownValue), icon: parts.icon, label: parts.label, primary: true)]
      }
      guard case .button(let action, let command, _) = interpreter.resolve(node, item: nil) else { return [] }
      return [
        LevelAction(
          meta: meta, action: action, command: command, icon: parts.icon,
          label: parts.label, primary: isPrimary(command, bind: bind, of: tile))
      ]
    }
  }

  /// Both directions of a tile whose state is not known (planning#1465), where its one primary button would be: two buttons,
  /// neither the primary (so neither is filled), each with the hub's label and its own glyph (`LevelPairIcons`), and each run as a
  /// primary would be, its confirmation kept. A tile with no pair draws none, as before.
  private static func pair(_ tile: WatchTile, _ meta: WidgetNodeMeta, slot: String?, ownValue: String?) -> [LevelAction] {
    guard tile.primary == nil else { return [] }
    return tile.pair.compactMap { direction in
      LevelData.command(direction, tile, slot: slot).map { run in
        LevelAction(
          meta: meta, action: run.action, command: run.command.valuing(ownValue),
          icon: .icon(key: LevelPairIcons.key(direction.id), size: .xs, ink: .foreground), label: direction.label)
      }
    }
  }

  private static let primaryBind = "commands.primary."

  /// A button that binds a command of its own (a cover's Open, Stop and Close) is the primary when its command runs the action
  /// the tile names as its primary: the last word of the command's action (`control:cover.close`) is the tile's `primary.id`. A command that
  /// asks first names the page and not the movement (`device.open`): the button's own name (`commands.primary.cover.close`) says it.
  static func isPrimary(_ command: WidgetCommand?, bind: String?, of tile: WatchTile) -> Bool {
    guard let primary = tile.primary?.id, !tile.primaryGated, let action = command?.action else { return false }
    let name = action == LevelData.openAction ? bind.flatMap { $0.hasPrefix(primaryBind) ? $0 : nil } ?? "" : action
    return name.split(whereSeparator: { $0 == "." || $0 == ":" }).last.map(String.init) == primary
  }

  /// The value a slider's controls node reads, with its unit; nil when the node holds no stepper.
  private static func stepperValue(_ draw: WidgetDraw) -> String? {
    guard case .controls(let drawn, _, _, _) = draw else { return nil }
    for case .stepper(_, let value, _) in drawn { return value }
    return nil
  }

  /// The `-` and `+` of a slider (the controls node of an S or Row tree), as one action. Any other control kind has no place in a
  /// cell of one line of buttons.
  private static func stepperAction(_ draw: WidgetDraw, _ meta: WidgetNodeMeta, _ tile: WatchTile) -> LevelAction? {
    guard case .controls(let drawn, _, _, _) = draw else { return nil }
    for case .stepper(let minus, _, let plus) in drawn {
      // The two are icons alone: what a screen reader says is the hub's own word for each (`rowActions`), when it sent one.
      func action(_ button: DrawControlButton, _ part: WatchTileRowLabel.Part) -> LevelAction {
        LevelAction(
          meta: meta, action: .deviceRun, command: button.command, icon: button.icon.map { .icon(key: $0, size: .xs, ink: .foreground) },
          label: button.label ?? tile.rowLabel(button.command?.action, part))
      }
      var first = action(minus, .minus)
      first.companion = [action(plus, .plus)]
      return first
    }
    return nil
  }

  /// A root child that carries readings is a group: a single `value`, or a column with a literal header over rows of
  /// (literal label, value). A controls leaf is an extra, not a group.
  private static func group(_ node: WidgetNode, _ device: LevelDevice, _ interpreter: WidgetInterpreter) -> LevelGroup? {
    guard node.meta.priority != nil else { return nil }
    func reading(_ leaf: WidgetNode, label: String?) -> LevelReading? {
      guard case .value = leaf.untagged, let text = plain(interpreter.resolve(leaf, item: nil)) else { return nil }
      return LevelReading(label: label, text: text, isKnown: text != WidgetFormatter.dash)
    }
    switch node.untagged {
    case .value(let bind, _, _, _, _):
      let key = bind.split(separator: ".").first.map(String.init) ?? bind
      // A value that reads null draws nothing: no box, no dash.
      return reading(node, label: nil).flatMap { $0.isKnown ? $0 : nil }.map { LevelGroup(label: device.design.source(key)?.label, readings: [$0], meta: node.meta) }
    case .stack(.column, _, _, _, let children):
      let header = children.first?.literalText
      let rows = children.dropFirst().compactMap { row -> LevelReading? in
        guard let leaf = row.childNodes.first(where: { if case .value = $0.untagged { return true } else { return false } }) else { return nil }
        return reading(leaf, label: row.childNodes.lazy.compactMap(\.literalText).first)
      }
      return rows.isEmpty ? nil : LevelGroup(label: header, readings: rows, meta: node.meta)
    default: return nil
    }
  }

  static func plain(_ draw: WidgetDraw) -> String? {
    switch draw {
    case .text(let text, _, _, _, _, _, _): return text
    case .slot(_, let inner): return plain(inner)
    default: return nil
    }
  }
}

extension WidgetDraw {
  /// A button's face read back: its icon draw and its label text.
  var faceParts: (icon: WidgetDraw?, label: String?) {
    guard case .stack(_, _, _, _, let children) = self else { return (nil, nil) }
    let icon = children.first { if case .icon = $0 { return true } else { return false } }
    return (icon, children.lazy.compactMap { LevelParts.plain($0) }.first)
  }
}
