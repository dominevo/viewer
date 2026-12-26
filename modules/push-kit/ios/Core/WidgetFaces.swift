import Foundation

// What a face draws from a stored tree (planning#1617, planning#1628). A design keeps the tree it was saved with, and a face is
// 42 to 180 pt wide: the parts that depend on that room (the ends of an arc, a chart under a number, a name that fits) are
// decided here, from the tree and the design's own sources. So a design saved before this improves by itself, and an app older
// than this draws the same tree as it always did. The designer's preview decides the same way (`preview-faces.ts`).

extension WidgetInterpreter {
  /// The resolved tree of a size class as its face draws it; any tree a face has no rule for is drawn as it is.
  func faced(_ drawn: WidgetDraw, from tree: WidgetNode, size: WidgetSizeClass) -> WidgetDraw {
    if size.isRound { return round(drawn, from: tree) }
    if size == .accessoryRectangular { return wide(drawn, from: tree) }
    return drawn
  }

  // MARK: Round

  private func round(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw {
    // A ring alone on a round face takes the whole face.
    if case .gauge(let fraction, let look, let token, let ink, let center) = drawn, look.style == .ring || look.style == .full {
      return .gauge(fraction: fraction, look: look.filling, size: token, ink: ink, center: center)
    }
    // The three rows alone on a round face are the whole of it too.
    if case .stack(.column, _, _, _, let rows) = drawn, rows.count == 3,
      case .text(let low, _, _, .muted, _, _) = rows[0], case .text(_, _, _, let ink, _, _) = rows[1], ink != .muted,
      case .text(let high, _, _, .muted, _, _) = rows[2]
    {
      return .faceRows(low: low, center: rows[1], high: high)
    }
    // And so is a plain value, alone or with its unit.
    if case .stack(_, _, _, _, let nodes) = tree, Self.isPlainValue(nodes),
      case .stack(.column, _, _, _, let rows) = drawn, let number = rows.first, case .text = number
    {
      guard rows.count > 1, case .text(let unit, _, _, _, _, _) = rows[1] else { return .faceValue(center: number, unit: "") }
      return .faceValue(center: number, unit: unit)
    }
    return drawn
  }

  /// `<key>.number`, alone or followed by `<key>.unit`.
  private static func isPlainValue(_ nodes: [WidgetNode]) -> Bool {
    guard (1...2).contains(nodes.count), nodes[0].textBind?.hasSuffix(".number") == true else { return false }
    return nodes.count == 1 || nodes[1].textBind?.hasSuffix(".unit") == true
  }

  // MARK: Rectangular

  private func wide(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw {
    guard case .stack(let axis, _, _, _, let parts) = drawn else { return drawn }
    if axis == .row, parts.count == 2, let row = ringRow(parts[0], beside: parts[1]) { return row }
    return drawn
  }

  /// An open arc with at least one end, beside its name and value.
  private func ringRow(_ ring: WidgetDraw, beside: WidgetDraw) -> WidgetDraw? {
    guard case .gauge(let fraction, let look, let token, let ink, let center) = ring, look.style == .ring, look.low != nil || look.high != nil,
      case .stack(.column, _, _, _, let rows) = beside, (1...3).contains(rows.count)
    else { return nil }
    let texts = rows.filter { if case .text = $0 { return true } else { return false } }
    guard let value = texts.last, texts.count <= 2 else { return nil }
    var range = "\(look.low ?? WidgetFormatter.dash) – \(look.high ?? WidgetFormatter.dash)"
    // The range row as the design writes it (its unit), when both ends have an answer.
    if case .stack(_, _, _, _, let parts)? = rows.last, case .text(let written, _, _, _, _, _)? = parts.first { range = written }
    return .ringRow(
      ring: .gauge(fraction: fraction, look: look.filling, size: token, ink: ink, center: center),
      name: texts.count == 2 ? texts[0] : nil, value: value, range: range)
  }
}

extension WidgetNode {
  /// The node and everything under it, in the order it is written.
  var parts: [WidgetNode] {
    switch self {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [self] + children.flatMap(\.parts)
    case .list(_, _, _, _, _, _, _, let item, let overflow, let empty): return [self] + [item, overflow, empty].compactMap { $0 }.flatMap(\.parts)
    case .gauge(_, _, _, _, let center, _, _): return [self] + (center?.parts ?? [])
    case .button(_, _, let child): return [self] + child.parts
    case .tagged(_, let inner): return inner.parts
    default: return [self]
    }
  }

  /// What a text node reads; nil for any other node.
  var textBind: String? {
    if case .text(_, let bind, _) = self { return bind }
    return nil
  }
}
