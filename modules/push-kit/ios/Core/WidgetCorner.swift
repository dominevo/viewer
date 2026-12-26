import Foundation

// The corner of a watch face (planning#1628). The system draws it: one large text or icon, and a label it bends along the bezel,
// which is a gauge with its ends at the two extremities or a line of text. So the corner is not a tree but these parts, taken
// from the tree the design keeps for a round face. An app older than this draws that tree small in the corner.

public struct WidgetCorner: Equatable, Sendable {
  public enum Face: Equatable, Sendable {
    case text(String)
    case icon(key: String, ink: DrawInk)
  }

  /// The curved gauge; `ends` is nil where they are too long for it.
  public struct Gauge: Equatable, Sendable {
    public let fraction: Double
    public let look: DrawGaugeLook
    public let ink: DrawInk
    public let ends: DrawWholeEnds?
  }

  public let face: Face
  public let gauge: Gauge?
  /// The curved text of a corner with no gauge.
  public let label: String
  /// What a screen reader says for the gauge: its name, then the value with its unit and the range, drawn or not.
  public let spoken: DrawSpoken?
  /// What the number says when neither it nor the label writes its unit; nil when the corner says itself.
  public var spokenFace: String? = nil
}

extension WidgetInterpreter {
  /// What the corner shows of this design; nil when it has no tree for it.
  public func corner() -> WidgetCorner? {
    guard let tree = design.tree(for: .accessoryCorner)?.bounded(), shown(tree, item: nil) else { return nil }
    let parts = tree.parts
    if case .icon(let key, let ink)? = cornerIcon(parts) {
      // An icon says what it is, the label what state it is in.
      let state = design.sources.first { $0.kind.readsValue }.map { word("\($0.key).text") } ?? ""
      return WidgetCorner(face: .icon(key: key, ink: ink), gauge: nil, label: Self.joined([state, design.name]), spoken: nil)
    }
    guard let key = parts.compactMap(\.readKey).first(where: { design.source($0)?.kind.readsValue == true }), let source = design.source(key) else { return nil }
    let units = design.sizes.values.contains { $0.showsUnit(of: key) }
    let value = data.values[key]
    let unit = units ? value.flatMap { shownUnit(source, $0) } : nil
    // A symbol stands with the number; a word goes to the label.
    let mark = unit.map { $0.hasPrefix("°") ? "°" : $0.hasPrefix("%") ? "%" : "" } ?? ""
    let hasNumber = value?.number != nil
    let face = WidgetCorner.Face.text(word("\(key).number") + (hasNumber ? mark : ""))
    let gauge = value.flatMap { cornerGauge(parts, source, $0) }
    return WidgetCorner(
      face: face, gauge: gauge, label: Self.joined([hasNumber && mark.isEmpty ? unit ?? "" : "", spokenName(source)]),
      spoken: gauge == nil ? nil : value.map { spoken(source, $0) }, spokenFace: gauge == nil && !units ? spokenPart("\(key).number") : nil)
  }

  private static func joined(_ words: [String]) -> String { words.filter { !$0.isEmpty }.joined(separator: " · ") }

  private func word(_ path: String) -> String {
    if case .text(let word)? = field(path, item: nil) { return word }
    return WidgetFormatter.dash
  }

  /// An icon that stands alone: with a value beside it, the value is the corner.
  private func cornerIcon(_ parts: [WidgetNode]) -> WidgetCorner.Face? {
    guard !parts.contains(where: { $0.readKey != nil }) else { return nil }
    for part in parts {
      if case .icon = part, case .icon(let key, _, let ink) = resolve(part, item: nil) { return .icon(key: key, ink: ink) }
    }
    return nil
  }

  /// The gauge of a style with a range: a ring, or the three rows, whose ends are the same two.
  private func cornerGauge(_ parts: [WidgetNode], _ source: WidgetSource, _ value: WidgetValue) -> WidgetCorner.Gauge? {
    guard parts.contains(where: { if case .gauge = $0 { return true } else { return $0.textBind == "\(source.key).min" } }),
      let fraction = WidgetGauge.fraction(source: source, values: data.values)
    else { return nil }
    let ends = gaugeEnds(source, value)
    var look = DrawGaugeLook(style: .ring, marker: true, zones: [], low: ends.low, high: ends.high, whole: ends.whole?.ends)
    var ink = ink(.accent, item: nil)
    for part in parts {
      guard case .gauge = part, case .gauge(_, let drawn, _, let drawnInk, _) = resolve(part, item: nil) else { continue }
      look = DrawGaugeLook(style: .ring, marker: true, zones: drawn.zones, scale: drawn.scale, low: ends.low, high: ends.high, whole: ends.whole?.ends, coloured: drawn.coloured)
      ink = drawnInk
    }
    return WidgetCorner.Gauge(fraction: fraction, look: look, ink: ink, ends: GaugeFace.cornerEnds(look))
  }
}

extension WidgetNode {
  /// The source a node reads a value of; nil for one that reads none.
  var readKey: String? {
    let bind: String?
    switch self {
    case .text(_, let path, _): bind = path
    case .value(let path, _, _, _, _), .gauge(let path, _, _, _, _, _, _), .sparkline(let path, _, _, _): bind = path
    default: bind = nil
    }
    return bind.flatMap { $0.split(separator: ".").first.map(String.init) }
  }

  /// Whether the tree writes the unit of `key` beside its value.
  func showsUnit(of key: String) -> Bool {
    parts.contains { part in
      if case .value(let bind, _, _, _, _) = part { return bind == key || bind.hasPrefix("\(key).") }
      return part.textBind == "\(key).unit" || part.textBind == "\(key).text"
    }
  }
}
