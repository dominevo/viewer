import Foundation

// The `spans` leaf (planning#1728): a row of up to seven equal cells, each with its own head, and bars under the heads that
// cover one cell or several without a break. The interpreter resolves the cells and the bars; which bars fit depends on the
// height the host has, so the packing is a pure function it calls with the number of lanes.

public struct DrawSpanCell: Equatable, Sendable {
  public let head: WidgetDraw
  /// Where a tap anywhere on the column lands.
  public let link: String?
  public let spoken: String?
}

public struct DrawSpanBar: Equatable, Sendable {
  public let title: String
  public let ink: DrawInk
  /// The first and the last cell it covers.
  public let from: Int
  public let to: Int
  /// It begins, and ends, in this row: an end that does not is cut square, because the bar goes on in another row.
  public let opens: Bool
  public let closes: Bool

  func covers(_ column: Int) -> Bool { from <= column && column <= to }
}

public struct DrawSpans: Equatable, Sendable {
  public static let maxCells = 7

  /// The measures, in points: the head, where the first lane starts, a bar, and the step from a lane to the next.
  public static let headHeight = 15.0
  static let firstLane = 17.0
  public static let barHeight = 11.5
  static let lanePitch = 12.5

  public let cells: [DrawSpanCell]
  /// In the order they take their lanes.
  public let bars: [DrawSpanBar]
  /// The ink of a bar's title, and of a count: a tinted background has its own.
  public var titleInk = DrawInk.foreground
  public var countInk = DrawInk.muted

  public struct Placed: Equatable, Sendable {
    public let bar: DrawSpanBar
    public let lane: Int
  }

  public struct Packed: Equatable, Sendable {
    public let bars: [Placed]
    /// The bars a column leaves out, by column. The count stands in the last lane.
    public let more: [Int: Int]
    public let lanes: Int
  }

  /// The top of a lane.
  public static func top(lane: Int) -> Double { firstLane + Double(lane) * lanePitch }

  /// How many lanes a row this tall holds whole.
  public static func lanes(height: Double) -> Int {
    max(0, Int(((height - firstLane + lanePitch - barHeight) / lanePitch).rounded(.down)))
  }

  /// Every bar in the first lane that is free over all its columns. A column with more bars than lanes gives its last lane to
  /// the count of what it leaves out, so a bar of that lane is left out too, in every column it covers. Every bar is packed or
  /// counted: the lanes bound what is drawn (one bar a column in each), never the number of events.
  public static func pack(_ bars: [DrawSpanBar], lanes: Int) -> Packed {
    guard lanes > 0 else { return Packed(bars: [], more: [:], lanes: 0) }
    // The columns taken in each lane; a bar that finds none free has the lane under the last.
    var taken = Array(repeating: Set<Int>(), count: lanes)
    let placed = bars.map { bar in
      let lane = taken.firstIndex { !$0.contains(where: bar.covers) } ?? lanes
      if lane < lanes { taken[lane].formUnion(bar.from...bar.to) }
      return Placed(bar: bar, lane: lane)
    }
    var hidden = Set(placed.indices.filter { placed[$0].lane >= lanes })
    while true {
      let counted = Set(hidden.flatMap { placed[$0].bar.from...placed[$0].bar.to })
      let pushed = placed.indices.filter { index in
        !hidden.contains(index) && placed[index].lane == lanes - 1 && counted.contains(where: placed[index].bar.covers)
      }
      if pushed.isEmpty { break }
      hidden.formUnion(pushed)
    }
    let more = hidden.flatMap { placed[$0].bar.from...placed[$0].bar.to }.reduce(into: [Int: Int]()) { $0[$1, default: 0] += 1 }
    return Packed(bars: placed.indices.filter { !hidden.contains($0) }.map { placed[$0] }, more: more, lanes: lanes)
  }

  public func packed(height: Double) -> Packed { Self.pack(bars, lanes: Self.lanes(height: height)) }
}

extension WidgetInterpreter {
  /// The cells (`link`, `spoken`, and whatever `head` binds) and the bars (`title`, `color`, `from`, `to`, `opens`, `closes`).
  func spans(cells: String, bars: String, head: WidgetNode, item: WidgetItem?) -> WidgetDraw {
    func word(_ row: WidgetItem, _ name: String) -> String? {
      if case .text(let text)? = row[name], !text.isEmpty { return text }
      return nil
    }
    func column(_ row: WidgetItem, _ name: String) -> Int? {
      if case .number(let value)? = row[name] { return Int(exactly: value.rounded()) }
      return nil
    }
    let found = items(cells, item: item).prefix(DrawSpans.maxCells)
    let last = found.count - 1
    let drawn = items(bars, item: item).compactMap { row -> DrawSpanBar? in
      guard let from = column(row, "from"), let to = column(row, "to"), from <= to, from <= last, to >= 0 else { return nil }
      return DrawSpanBar(
        title: word(row, "title") ?? "", ink: ink(.data, bind: "$.color", item: row), from: max(from, 0), to: min(to, last),
        opens: row["opens"] != .flag(false), closes: row["closes"] != .flag(false))
    }
    return .spans(
      DrawSpans(
        cells: found.map { DrawSpanCell(head: resolve(head, item: $0), link: word($0, "link"), spoken: word($0, "spoken")) }, bars: Array(drawn),
        titleInk: ink(.foreground, item: nil), countInk: ink(.muted, item: nil)))
  }
}
