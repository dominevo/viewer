import Foundation

// The widget tree (planning#1399): what one size class of a design draws, as DATA. A tree is a closed set of primitives
// (containers and leaves) whose sizes, spacing and colours are tokens, never numbers or hex. It is platform neutral on
// purpose (the web dashboard reads the same document); the one SwiftUI host paints what `WidgetInterpreter` resolves.
// Decoding is lenient: a word this build does not know becomes a default token, an unknown node kind becomes a notice
// node, and a tree beyond the bounds is cut (WidgetKit has a memory budget).

public enum WidgetBounds {
  public static let maxDepth = 8
  public static let maxNodes = 64
  /// The items a `timeline` lays out.
  public static let maxTimelineItems = 24
  public static let maxListLimit = 12
  public static let maxGridCols = 7
}

// MARK: Tokens

public enum WidgetSpace: String, Codable, Sendable { case none, xs, s, m, l, xl }
/// `xxs` is the smallest text: the lines inside a dense grid cell (a month day), where `xs` is a heading.
public enum WidgetSize: String, Codable, Sendable { case xxs, xs, s, m, l, xl, xxl, display }
public enum WidgetWeight: String, Codable, Sendable { case regular, medium, semibold }
public enum WidgetAxis: String, Codable, Sendable { case row, column }
public enum WidgetAlign: String, Codable, Sendable { case start, center, end, baseline }
public enum WidgetShape: String, Codable, Sendable { case rect, circle, capsule }
public enum WidgetGaugeStyle: String, Codable, Sendable { case ring, bar }
public enum WidgetBackground: String, Codable, Sendable { case surface, accent, picture, none }

/// The palette roles a node may be inked with, and the three inks that come from the data (`accent`: the design's role,
/// `tone`: the bound tile's tone, `data`: a colour the bound item carries).
public enum WidgetInk: String, Codable, Sendable {
  case foreground, muted, subtle, primary, success, warning, danger, info, live, favourite, onPicture
  case accent, tone, data
  /// The ink on the calendar's accent circle: white on the primary accent, the role's `on` ink on any other.
  case onAccent
}

/// What a tap on a button does; the host maps it to an App Intent.
public enum WidgetAction: String, Codable, Sendable {
  case calendarPrevious = "calendar.previous"
  case calendarNext = "calendar.next"
  case calendarToday = "calendar.today"
}

extension KeyedDecodingContainer {
  /// A token that falls to `fallback` when absent or a word this build does not know.
  func token<T: Decodable>(_ key: Key, _ fallback: T) -> T {
    (try? decodeIfPresent(T.self, forKey: key)).flatMap { $0 } ?? fallback
  }

  func optionalToken<T: Decodable>(_ key: Key) -> T? { (try? decodeIfPresent(T.self, forKey: key)).flatMap { $0 } }
}

// MARK: Nodes

/// What every container shares. `fillBind` / `dim` read a field of the bound item.
public struct WidgetBox: Equatable, Sendable {
  public var pad: WidgetSpace = .none
  public var fill: WidgetInk?
  public var fillBind: String?
  /// The fill is drawn soft (a tint over the surface), not solid.
  public var soft = false
  public var outline: WidgetInk?
  public var shape: WidgetShape = .rect
  public var grow = false
  /// A flag field: when it is false the node is drawn dimmed.
  public var dimUnless: String?
  /// The node takes the space left on the PARENT's cross axis too, so a list of rows fills the height it is given.
  public var stretch = false
  /// A flag field: the fill is drawn only while it is true (today's circle).
  public var fillIf: String?

  public init() {}

  init(_ container: KeyedDecodingContainer<WidgetNode.Key>) {
    stretch = container.token(.stretch, false)
    fillIf = container.optionalToken(.fillIf)
    pad = container.token(.pad, WidgetSpace.none)
    fill = container.optionalToken(.fill)
    fillBind = container.optionalToken(.fillBind)
    soft = container.token(.soft, false)
    outline = container.optionalToken(.outline)
    shape = container.token(.shape, WidgetShape.rect)
    grow = container.token(.grow, false)
    dimUnless = container.optionalToken(.dimUnless)
  }
}

public struct WidgetTextStyle: Equatable, Sendable {
  public var size: WidgetSize = .m
  public var weight: WidgetWeight = .regular
  public var ink: WidgetInk = .foreground
  public var inkBind: String?
  public var lines = 1
  public var shrink = false
  /// The text takes the space left in its row (a header cell per column) and sits at `align` inside it.
  public var grow = false
  public var align: WidgetAlign = .start
  /// A reserved width in characters of the text's own size (a week-number column the header shares), 0 = the text's own.
  public var width = 0

  public init() {}

  init(_ container: KeyedDecodingContainer<WidgetNode.Key>) {
    grow = container.token(.grow, false)
    align = container.token(.align, WidgetAlign.start)
    width = min(max(container.token(.width, 0), 0), 12)
    size = container.token(.size, WidgetSize.m)
    weight = container.token(.weight, WidgetWeight.regular)
    ink = container.token(.ink, WidgetInk.foreground)
    inkBind = container.optionalToken(.inkBind)
    lines = min(max(container.token(.lines, 1), 1), 4)
    shrink = container.token(.shrink, false)
  }
}

/// The bounds enforced WHILE a tree is decoded (planning#1399): a decoder carrying one of these in its `userInfo`
/// (`JSONDecoder.widget()`) refuses a node past the depth or the node budget before reading its children, so a hostile
/// document never builds the tree it then has to cut. `reset()` starts the budget of the next size class.
public final class WidgetDecodeGuard: @unchecked Sendable {
  private var depth = 0
  private var nodes = 0
  /// Nodes the decoder was asked for, and the ones it refused (diagnostics and specs).
  public private(set) var visited = 0
  public private(set) var refused = 0

  public init() {}

  func reset() {
    depth = 0
    nodes = 0
  }

  /// True when the node may be read; the caller then owes a `leave()`.
  func enter() -> Bool {
    visited += 1
    guard depth < WidgetBounds.maxDepth, nodes < WidgetBounds.maxNodes else {
      refused += 1
      return false
    }
    depth += 1
    nodes += 1
    return true
  }

  func leave() { depth -= 1 }
}

extension CodingUserInfoKey {
  public static let widgetGuard = CodingUserInfoKey(rawValue: "dominevo.widget.decode.guard")!
}

extension JSONDecoder {
  /// The decoder the widget documents are read with: the tree bounds are enforced as it goes.
  public static func widget() -> JSONDecoder {
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = WidgetDecodeGuard()
    return decoder
  }
}

public indirect enum WidgetNode: Equatable, Sendable {
  case stack(axis: WidgetAxis, space: WidgetSpace, align: WidgetAlign, box: WidgetBox, children: [WidgetNode])
  case grid(cols: Int, space: WidgetSpace, box: WidgetBox, children: [WidgetNode])
  case list(of: String, axis: WidgetAxis, space: WidgetSpace, limit: Int, box: WidgetBox, item: WidgetNode, overflow: WidgetNode?, empty: WidgetNode?)
  case spacer
  case text(text: String?, bind: String?, style: WidgetTextStyle)
  case icon(key: String?, bind: String?, size: WidgetSize, ink: WidgetInk)
  case value(bind: String, unit: String?, size: WidgetSize, weight: WidgetWeight, ink: WidgetInk)
  case gauge(bind: String, style: WidgetGaugeStyle, size: WidgetSize, ink: WidgetInk, center: WidgetNode?)
  case sparkline(bind: String, ink: WidgetInk, size: WidgetSize)
  case image(bind: String)
  case deviceTile(bind: String)
  case button(action: WidgetAction, child: WidgetNode)
  case swatch(ink: WidgetInk, size: WidgetSize)
  /// Items with a `start` and an `end` on one numeric axis (`from`...`to`, in the unit the source chose: minutes of a day,
  /// seconds of a run), laid out in lanes where they overlap, with gridline `ticks` (`at`, `label`) and a `now` marker.
  /// Every name is a bind path; nothing in it knows what the axis measures.
  case timeline(of: String, ticks: String?, from: String, to: String, now: String?, size: WidgetSize)
  /// A kind this build does not know: drawn as the notice.
  case unsupported(String)

  enum Key: String, CodingKey {
    case kind, children, space, align, cols, of, axis, limit, item, overflow, empty, text, bind, key, size, weight, ink, inkBind
    case lines, shrink, unit, style, center, action, child, pad, fill, fillBind, soft, outline, shape, grow, dimUnless
    case ticks, from, to, now, stretch, fillIf, width
  }
}

extension WidgetNode: Decodable {
  public init(from decoder: Decoder) throws {
    // Without a guard (a plain decoder) the coding path still stops a runaway descent; `bounded()` does the rest.
    let state = decoder.userInfo[.widgetGuard] as? WidgetDecodeGuard
    let admitted = state?.enter() ?? (decoder.codingPath.count <= 6 * WidgetBounds.maxDepth)
    guard admitted else {
      self = .unsupported("limit")
      return
    }
    defer { if state != nil { state?.leave() } }
    let container = try decoder.container(keyedBy: Key.self)
    let kind = try container.decode(String.self, forKey: .kind)
    func children() -> [WidgetNode] { (try? container.decode([WidgetNode].self, forKey: .children)) ?? [] }
    func node(_ key: Key) -> WidgetNode? { (try? container.decodeIfPresent(WidgetNode.self, forKey: key)).flatMap { $0 } }
    let space: WidgetSpace = container.token(.space, .none)
    switch kind {
    case "row", "column":
      self = .stack(
        axis: kind == "row" ? .row : .column, space: space, align: container.token(.align, WidgetAlign.start),
        box: WidgetBox(container), children: children())
    case "grid":
      self = .grid(
        cols: min(max(container.token(.cols, 1), 1), WidgetBounds.maxGridCols), space: space, box: WidgetBox(container),
        children: children())
    case "list":
      guard let of: String = container.optionalToken(.of), let item = node(.item) else {
        self = .unsupported(kind)
        return
      }
      self = .list(
        of: of, axis: container.token(.axis, WidgetAxis.column), space: space,
        limit: min(max(container.token(.limit, 1), 1), WidgetBounds.maxListLimit), box: WidgetBox(container), item: item,
        overflow: node(.overflow), empty: node(.empty))
    case "spacer": self = .spacer
    case "text":
      self = .text(text: container.optionalToken(.text), bind: container.optionalToken(.bind), style: WidgetTextStyle(container))
    case "icon":
      self = .icon(
        key: container.optionalToken(.key), bind: container.optionalToken(.bind), size: container.token(.size, WidgetSize.m),
        ink: container.token(.ink, WidgetInk.foreground))
    case "value":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .value(
        bind: bind, unit: container.optionalToken(.unit), size: container.token(.size, WidgetSize.m),
        weight: container.token(.weight, WidgetWeight.semibold), ink: container.token(.ink, WidgetInk.foreground))
    case "gauge":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .gauge(
        bind: bind, style: container.token(.style, WidgetGaugeStyle.ring), size: container.token(.size, WidgetSize.m),
        ink: container.token(.ink, WidgetInk.accent), center: node(.center))
    case "sparkline":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .sparkline(bind: bind, ink: container.token(.ink, WidgetInk.accent), size: container.token(.size, WidgetSize.m))
    case "image":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .image(bind: bind)
    case "device-tile":
      guard let bind: String = container.optionalToken(.bind) else {
        self = .unsupported(kind)
        return
      }
      self = .deviceTile(bind: bind)
    case "button":
      guard let action: WidgetAction = container.optionalToken(.action), let child = node(.child) else {
        self = .unsupported(kind)
        return
      }
      self = .button(action: action, child: child)
    case "swatch":
      self = .swatch(ink: container.token(.ink, WidgetInk.data), size: container.token(.size, WidgetSize.m))
    case "timeline":
      guard let of: String = container.optionalToken(.of), let from: String = container.optionalToken(.from),
        let to: String = container.optionalToken(.to)
      else {
        self = .unsupported(kind)
        return
      }
      self = .timeline(
        of: of, ticks: container.optionalToken(.ticks), from: from, to: to, now: container.optionalToken(.now),
        size: container.token(.size, WidgetSize.xs))
    default: self = .unsupported(kind)
    }
  }
}

// MARK: Bounds

extension WidgetNode {
  /// The tree cut to `WidgetBounds`: a node past the depth or the node budget is dropped (the root itself becomes the
  /// notice when it cannot be kept).
  public func bounded() -> WidgetNode {
    var budget = WidgetBounds.maxNodes
    return clamp(depth: 1, budget: &budget) ?? .unsupported("limit")
  }

  private func clamp(depth: Int, budget: inout Int) -> WidgetNode? {
    guard depth <= WidgetBounds.maxDepth, budget > 0 else { return nil }
    budget -= 1
    func many(_ nodes: [WidgetNode], _ budget: inout Int) -> [WidgetNode] {
      var kept: [WidgetNode] = []
      for node in nodes {
        guard let clamped = node.clamp(depth: depth + 1, budget: &budget) else { break }
        kept.append(clamped)
      }
      return kept
    }
    switch self {
    case .stack(let axis, let space, let align, let box, let children):
      return .stack(axis: axis, space: space, align: align, box: box, children: many(children, &budget))
    case .grid(let cols, let space, let box, let children):
      return .grid(cols: cols, space: space, box: box, children: many(children, &budget))
    case .list(let of, let axis, let space, let limit, let box, let item, let overflow, let empty):
      guard let item = item.clamp(depth: depth + 1, budget: &budget) else { return nil }
      return .list(
        of: of, axis: axis, space: space, limit: limit, box: box, item: item,
        overflow: overflow?.clamp(depth: depth + 1, budget: &budget), empty: empty?.clamp(depth: depth + 1, budget: &budget))
    case .gauge(let bind, let style, let size, let ink, let center):
      return .gauge(bind: bind, style: style, size: size, ink: ink, center: center?.clamp(depth: depth + 1, budget: &budget))
    case .button(let action, let child):
      guard let child = child.clamp(depth: depth + 1, budget: &budget) else { return nil }
      return .button(action: action, child: child)
    default: return self
    }
  }

  /// Every node of the tree, parent before children (the bounds and the specs count with it).
  public var count: Int {
    switch self {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return 1 + children.reduce(0) { $0 + $1.count }
    case .list(_, _, _, _, _, let item, let overflow, let empty): return 1 + item.count + (overflow?.count ?? 0) + (empty?.count ?? 0)
    case .gauge(_, _, _, _, let center): return 1 + (center?.count ?? 0)
    case .button(_, let child): return 1 + child.count
    default: return 1
    }
  }
}

// MARK: Encoding

extension WidgetBox {
  func encode(to container: inout KeyedEncodingContainer<WidgetNode.Key>) throws {
    if pad != .none { try container.encode(pad, forKey: .pad) }
    try container.encodeIfPresent(fill, forKey: .fill)
    try container.encodeIfPresent(fillBind, forKey: .fillBind)
    if soft { try container.encode(soft, forKey: .soft) }
    try container.encodeIfPresent(outline, forKey: .outline)
    if shape != .rect { try container.encode(shape, forKey: .shape) }
    if grow { try container.encode(grow, forKey: .grow) }
    try container.encodeIfPresent(dimUnless, forKey: .dimUnless)
    if stretch { try container.encode(stretch, forKey: .stretch) }
    try container.encodeIfPresent(fillIf, forKey: .fillIf)
  }
}

/// A tree written back is the tree that was read: the app stamps the hub's list with a slot and stores it for the widget.
extension WidgetNode: Encodable {
  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    switch self {
    case .stack(let axis, let space, let align, let box, let children):
      try container.encode(axis.rawValue, forKey: .kind)
      try container.encode(space, forKey: .space)
      try container.encode(align, forKey: .align)
      try box.encode(to: &container)
      try container.encode(children, forKey: .children)
    case .grid(let cols, let space, let box, let children):
      try container.encode("grid", forKey: .kind)
      try container.encode(cols, forKey: .cols)
      try container.encode(space, forKey: .space)
      try box.encode(to: &container)
      try container.encode(children, forKey: .children)
    case .list(let of, let axis, let space, let limit, let box, let item, let overflow, let empty):
      try container.encode("list", forKey: .kind)
      try container.encode(of, forKey: .of)
      try container.encode(axis, forKey: .axis)
      try container.encode(space, forKey: .space)
      try container.encode(limit, forKey: .limit)
      try box.encode(to: &container)
      try container.encode(item, forKey: .item)
      try container.encodeIfPresent(overflow, forKey: .overflow)
      try container.encodeIfPresent(empty, forKey: .empty)
    case .spacer: try container.encode("spacer", forKey: .kind)
    case .text(let text, let bind, let style):
      try container.encode("text", forKey: .kind)
      try container.encodeIfPresent(text, forKey: .text)
      try container.encodeIfPresent(bind, forKey: .bind)
      try container.encode(style.size, forKey: .size)
      try container.encode(style.weight, forKey: .weight)
      try container.encode(style.ink, forKey: .ink)
      try container.encodeIfPresent(style.inkBind, forKey: .inkBind)
      try container.encode(style.lines, forKey: .lines)
      try container.encode(style.shrink, forKey: .shrink)
      if style.grow { try container.encode(style.grow, forKey: .grow) }
      if style.align != .start { try container.encode(style.align, forKey: .align) }
      if style.width > 0 { try container.encode(style.width, forKey: .width) }
    case .icon(let key, let bind, let size, let ink):
      try container.encode("icon", forKey: .kind)
      try container.encodeIfPresent(key, forKey: .key)
      try container.encodeIfPresent(bind, forKey: .bind)
      try container.encode(size, forKey: .size)
      try container.encode(ink, forKey: .ink)
    case .value(let bind, let unit, let size, let weight, let ink):
      try container.encode("value", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encodeIfPresent(unit, forKey: .unit)
      try container.encode(size, forKey: .size)
      try container.encode(weight, forKey: .weight)
      try container.encode(ink, forKey: .ink)
    case .gauge(let bind, let style, let size, let ink, let center):
      try container.encode("gauge", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encode(style, forKey: .style)
      try container.encode(size, forKey: .size)
      try container.encode(ink, forKey: .ink)
      try container.encodeIfPresent(center, forKey: .center)
    case .sparkline(let bind, let ink, let size):
      try container.encode("sparkline", forKey: .kind)
      try container.encode(bind, forKey: .bind)
      try container.encode(ink, forKey: .ink)
      try container.encode(size, forKey: .size)
    case .image(let bind):
      try container.encode("image", forKey: .kind)
      try container.encode(bind, forKey: .bind)
    case .deviceTile(let bind):
      try container.encode("device-tile", forKey: .kind)
      try container.encode(bind, forKey: .bind)
    case .button(let action, let child):
      try container.encode("button", forKey: .kind)
      try container.encode(action, forKey: .action)
      try container.encode(child, forKey: .child)
    case .swatch(let ink, let size):
      try container.encode("swatch", forKey: .kind)
      try container.encode(ink, forKey: .ink)
      try container.encode(size, forKey: .size)
    case .timeline(let of, let ticks, let from, let to, let now, let size):
      try container.encode("timeline", forKey: .kind)
      try container.encode(of, forKey: .of)
      try container.encodeIfPresent(ticks, forKey: .ticks)
      try container.encode(from, forKey: .from)
      try container.encode(to, forKey: .to)
      try container.encodeIfPresent(now, forKey: .now)
      try container.encode(size, forKey: .size)
    case .unsupported(let kind): try container.encode(kind, forKey: .kind)
    }
  }
}
