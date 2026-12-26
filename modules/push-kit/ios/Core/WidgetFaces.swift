import Foundation

// What a face draws from a stored tree (planning#1617, planning#1628). A design keeps the tree it was saved with, and a face is
// 42 to 180 pt wide: the parts that depend on that room (the ends of an arc, a chart under a number, a name that fits) are
// decided here, from the tree and the design's own sources. So a design saved before this improves by itself, and an app older
// than this draws the same tree as it always did. The designer's preview decides the same way (`preview-faces.tsx`).

extension WidgetInterpreter {
  /// The resolved tree of a size class as its face draws it; any tree a face has no rule for is drawn as it is.
  func faced(_ drawn: WidgetDraw, from tree: WidgetNode, size: WidgetSizeClass) -> WidgetDraw {
    if size.isRound { return round(drawn, from: tree) }
    if size == .accessoryRectangular { return wide(drawn, from: tree) }
    if size == .small || size == .medium { return homeTrend(drawn, from: tree) }
    return drawn
  }

  // MARK: Trend

  /// The trend of a tree that draws its arrow and not its change; nil when the hub answered none.
  private func bareTrend(_ tree: WidgetNode) -> (trend: WidgetValueTrend, source: WidgetSource, value: WidgetValue)? {
    guard let bind = tree.parts.compactMap(\.iconBind).first(where: { $0.hasSuffix(".trendIcon") }),
      !tree.parts.contains(where: { $0.textBind?.hasSuffix(".trend") == true })
    else { return nil }
    let key = String(bind.prefix { $0 != "." })
    guard let source = design.source(key), let value = data.values[key], let trend = value.trend else { return nil }
    return (trend, source, value)
  }

  /// On the Home Screen the arrow stands in a row of its own: the change follows it without its unit, as the design asks, and a
  /// screen reader says it with the unit and the time it looks back over.
  private func homeTrend(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw {
    guard let (trend, source, value) = bareTrend(tree) else { return drawn }
    let change = WidgetFormatter.change(trend.delta, like: value, format: source.format, bare: true, locale: locale)
    let ink = self.ink(.foreground, bind: "\(source.key).trendInk", item: nil)
    let text = WidgetDraw.text(change, size: .xs, weight: .regular, ink: ink, lines: 1, shrink: false)
    return drawn.following(arrow: Self.trendIcon(trend), with: text, spoken: trendText(trend, source, value))
  }

  // MARK: Round

  private func round(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw {
    // A ring alone on a round face takes the whole face.
    if case .gauge(let fraction, let look, let token, let ink, let center) = drawn, look.style == .ring || look.style == .full {
      guard look.style == .full else { return .gauge(fraction: fraction, look: look.filling(), size: token, ink: ink, center: center) }
      return .gauge(fraction: fraction, look: look.filling(icon: pickedIcon), size: token, ink: ink, center: percent(center, from: tree))
    }
    // The three rows alone on a round face are the whole of it too.
    if case .stack(.column, _, _, _, let rows) = drawn, rows.count == 3,
      case .text(let low, _, _, .muted, _, _, _) = rows[0], case .text(_, _, _, let ink, _, _, _) = rows[1], ink != .muted,
      case .text(let high, _, _, .muted, _, _, _) = rows[2]
    {
      return .faceRows(low: low, center: rows[1], high: high, spoken: spokenRows(tree))
    }
    // And so is a plain value, alone or with its unit.
    if case .stack(_, _, _, _, let nodes) = tree, Self.isPlainValue(nodes),
      case .stack(.column, _, _, _, let rows) = drawn, let number = rows.first, case .text = number
    {
      return .faceValue(center: number, foot: foot(of: nodes[0].textBind ?? "", unit: rows.dropFirst().first))
    }
    return drawn
  }

  /// The three rows are one reading: what the value is, and which end each of the others is.
  private func spokenRows(_ tree: WidgetNode) -> DrawSpoken? {
    guard let key = tree.parts.compactMap(\.readKey).first, let source = design.source(key), let value = data.values[key] else { return nil }
    return spoken(source, value)
  }

  /// The icon of the design's own look; nil when the person picked none, or one this build cannot draw.
  private var pickedIcon: String? { design.style.icon.flatMap { CatalogIcons.paths[$0] == nil ? nil : $0 } }

  /// A full ring has no row for a unit, and "%" is part of the number it fills: the number takes it when the design shows units.
  private func percent(_ center: WidgetDraw?, from tree: WidgetNode) -> WidgetDraw? {
    guard case .text(let number, let size, let weight, let ink, let lines, let shrink, _)? = center,
      let bind = tree.parts.compactMap(\.textBind).first(where: { $0.hasSuffix(".number") })
    else { return center }
    let key = String(bind.prefix { $0 != "." })
    guard let source = design.source(key), let value = data.values[key], value.number != nil, shownUnit(source, value)?.hasPrefix("%") == true,
      design.sizes.values.contains(where: { $0.showsUnit(of: key) })
    else { return center }
    return .text(number + "%", size: size, weight: weight, ink: ink, lines: lines, shrink: shrink)
  }

  /// What stands under a plain value: the trend or the line of a design that shows one elsewhere, else the unit it writes.
  private func foot(of bind: String, unit: WidgetDraw?) -> DrawFaceFoot {
    let key = String(bind.prefix { $0 != "." })
    if let source = design.source(key), let value = data.values[key], let trend = value.trend, design.binds("\(key).trendIcon") {
      let change = WidgetFormatter.change(abs(trend.delta), like: value, format: source.format, bare: true, locale: locale)
      return .trend(icon: Self.trendIcon(trend), change: change.trimmingCharacters(in: ["+"]), ink: .role(accentRole), spoken: trendText(trend, source, value))
    }
    if let points = data.values[key]?.series, points.count >= 2, design.charts(key) { return .line(points, ink: .role(accentRole)) }
    if case .text(let unit, _, _, _, _, _, _)? = unit, !unit.isEmpty { return .unit(unit) }
    return .nothing
  }

  /// `<key>.number`, alone or followed by `<key>.unit`.
  private static func isPlainValue(_ nodes: [WidgetNode]) -> Bool {
    guard (1...2).contains(nodes.count), nodes[0].textBind?.hasSuffix(".number") == true else { return false }
    return nodes.count == 1 || nodes[1].textBind?.hasSuffix(".unit") == true
  }

  // MARK: Rectangular

  private func wide(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw {
    if let named = namedGrid(drawn, from: tree) { return named }
    guard case .stack(let axis, _, _, _, let parts) = drawn else { return drawn }
    if axis == .row, parts.count == 2, let row = ringRow(parts[0], beside: parts[1]) { return row }
    if let changed = trendRow(drawn, from: tree) { return changed }
    if let marked = markedChart(drawn) { return marked }
    if let named = namedRows(drawn, from: tree) { return named }
    return drawn
  }

  /// The minimum, the value and the maximum fill the height and have no row for the name: it stands at the right of the value,
  /// and is left out where both do not fit.
  private func namedRows(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw? {
    guard case .stack(.column, let space, let align, let box, let rows) = drawn, !design.name.isEmpty,
      tree.parts.contains(where: { $0.textBind?.hasSuffix(".min") == true || $0.textBind?.hasSuffix(".minText") == true }),
      !tree.parts.contains(where: { $0.textBind == "design.name" }), rows.count <= 3,
      let at = rows.firstIndex(where: { if case .text = $0 { return true } else { return false } })
    else { return nil }
    let value = rows[at]
    let named = WidgetDraw.stack(
      axis: .row, space: .m, align: .center, box: DrawBox(),
      children: [value, .spacer, .text(design.name, size: .s, weight: .regular, ink: .muted, lines: 1, shrink: false)])
    return .stack(axis: .column, space: space, align: align, box: box, children: rows.enumerated().map { $0.offset == at ? .fitting([named, value]) : $0.element })
  }

  /// A grid of bare values, alone or under its title: each value takes its own short name before it, all of them or none, so a
  /// value is never the only one without. Where they do not fit the values are as small as the names, and where that is not
  /// enough the grid is as it is written.
  private func namedGrid(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw? {
    if case .stack(.column, let space, let align, let box, let rows) = drawn, case .stack(_, _, _, _, let nodes) = tree, rows.count == 2, nodes.count == 2,
      let grid = namedGrid(rows[1], from: nodes[1])
    {
      return .stack(axis: .column, space: space, align: align, box: box, children: [rows[0], grid])
    }
    guard case .grid(2, let space, _, let cells) = drawn, case .grid(_, _, _, let nodes) = tree, cells.count == nodes.count, cells.count > 1,
      !tree.parts.contains(where: { $0.textBind?.hasSuffix(".label") == true })
    else { return nil }
    let pairs = zip(cells, nodes).compactMap { cell, node -> (name: String, value: WidgetDraw)? in
      guard let name = node.parts.compactMap(\.readKey).first.flatMap({ design.source($0)?.label }), !name.isEmpty, let value = cell.onlyText else { return nil }
      return (name, value)
    }
    guard pairs.count == cells.count else { return nil }
    func named(_ index: Int, small: Bool) -> WidgetDraw {
      let (name, value) = pairs[index]
      return .stack(
        axis: .row, space: .s, align: .center, box: DrawBox(),
        children: [.text(name, size: .xs, weight: .regular, ink: .muted, lines: 1, shrink: false), small ? value.sized(.xs) : value])
    }
    func columns(small: Bool) -> WidgetDraw {
      let sides = [0, 1].map { side -> WidgetDraw in
        .stack(axis: .column, space: space, align: .start, box: DrawBox(), children: stride(from: side, to: pairs.count, by: 2).map { named($0, small: small) })
      }
      return .stack(axis: .row, space: .s, align: .start, box: DrawBox(), children: [sides[0], .spacer, sides[1]])
    }
    return .fitting([columns(small: false), columns(small: true), drawn])
  }

  /// A chart with its extremes marked holds two numbers: it takes the height the face has under the name.
  private func markedChart(_ drawn: WidgetDraw) -> WidgetDraw? {
    guard case .stack(.column, let space, let align, let box, let rows) = drawn, rows.count == 2,
      case .sparkline(let spark, let ink, _) = rows[1], spark.style == .extremes
    else { return nil }
    return .stack(axis: .column, space: space, align: align, box: box, children: [rows[0], .sparkline(spark, ink: ink, size: .l)])
  }

  /// A value beside its trend's arrow takes the change after it, both in the design's colour.
  private func trendRow(_ drawn: WidgetDraw, from tree: WidgetNode) -> WidgetDraw? {
    guard case .stack(let axis, let space, let align, let box, let rows) = drawn, let (trend, source, value) = bareTrend(tree) else { return nil }
    let change = WidgetFormatter.change(trend.delta, like: value, format: source.format, bare: true, locale: locale)
    let accent = DrawInk.role(accentRole)
    return .stack(
      axis: axis, space: space, align: align, box: box,
      children: rows.map { row in
        guard case .stack(.row, let gap, let place, let inner, let parts) = row, parts.count == 2, case .text = parts[0] else { return row }
        return .stack(
          axis: .row, space: gap, align: place, box: inner,
          children: [
            parts[0], .icon(key: Self.trendIcon(trend), size: .s, ink: accent),
            .text(change, size: .s, weight: .semibold, ink: accent, lines: 1, shrink: false),
          ])
      })
  }

  /// An open arc with at least one end, beside its name and value. It asks for ends large enough to leave the range text out.
  private func ringRow(_ ring: WidgetDraw, beside: WidgetDraw) -> WidgetDraw? {
    guard case .gauge(let fraction, let look, let token, let ink, let center) = ring, look.style == .ring, look.low != nil || look.high != nil,
      case .stack(.column, _, _, _, let rows) = beside, (1...3).contains(rows.count)
    else { return nil }
    let texts = rows.filter { if case .text = $0 { return true } else { return false } }
    guard let value = texts.last, texts.count <= 2 else { return nil }
    var range = "\(look.low ?? WidgetFormatter.dash) – \(look.high ?? WidgetFormatter.dash)"
    // The range row as the design writes it (its unit), when both ends have an answer.
    if case .stack(_, _, _, _, let parts)? = rows.last, case .text(let written, _, _, _, _, _, _)? = parts.first { range = written }
    return .ringRow(
      ring: .gauge(fraction: fraction, look: look.filling(smallestEnds: GaugeFace.legibleBeside), size: token, ink: ink, center: center),
      name: texts.count == 2 ? texts[0] : nil, value: value, range: range)
  }
}

extension WidgetDraw {
  /// The drawing with `text` after `arrow` where that is alone in its row, at any depth; the two are one element, said as `words`.
  fileprivate func following(arrow: String, with text: WidgetDraw, spoken words: String) -> WidgetDraw {
    guard case .stack(let axis, let space, let align, let box, let children) = self else { return self }
    if axis == .row, children.count == 1, case .icon(arrow, _, _) = children[0] {
      var said = box
      said.accessibility = words
      return .stack(axis: axis, space: space, align: align, box: said, children: [children[0], text])
    }
    return .stack(
      axis: axis, space: space, align: align, box: box, children: children.map { $0.following(arrow: arrow, with: text, spoken: words) })
  }

  /// The text a cell is, alone or in a column of its own.
  fileprivate var onlyText: WidgetDraw? {
    switch self {
    case .text: return self
    case .stack(_, _, _, _, let children) where children.count == 1: return children[0].onlyText
    default: return nil
    }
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

  /// What an icon node reads; nil for any other node.
  var iconBind: String? {
    if case .icon(_, let bind, _, _) = self { return bind }
    return nil
  }

  /// What a text node reads; nil for any other node.
  var textBind: String? {
    if case .text(_, let bind, _) = self { return bind }
    return nil
  }
}

extension WidgetDesign {
  /// Whether any of its trees draws an icon that reads `bind`.
  func binds(_ bind: String) -> Bool { sizes.values.contains { $0.parts.contains { $0.iconBind == bind } } }

  /// Whether any of its trees draws the series of `key` as a line, an area or bars. The extremes are about two numbers, which
  /// a round face has no room for.
  func charts(_ key: String) -> Bool {
    sizes.values.contains {
      $0.parts.contains { part in
        guard case .sparkline(let bind, _, _, let style) = part else { return false }
        return style != .extremes && (bind == key || bind == "\(key).series")
      }
    }
  }
}
