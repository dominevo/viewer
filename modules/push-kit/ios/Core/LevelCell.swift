import Foundation

// The cells a level design is drawn in (planning#1417): one enum, one fixed height per family. A cell is never stretched to
// the room it is given: its content is packed from the top and the spare height stays empty below it, so a grid of cells keeps
// one rhythm whatever each device has to say.

public enum LevelCell: String, CaseIterable, Sendable {
  /// The small widget: icon, headline, name, one secondary line and the primary control.
  case small
  /// The medium tile with every group: the header, the extras and up to six group boxes in three columns. Two grid rows tall.
  case mediumFull
  /// The medium tile in one grid row: the header and up to three group boxes.
  case mediumStrip
  /// Always two levels: icon, name and "state · value", then the actions in equal widths.
  case row
  /// The compact cell: icon and name. The whole cell runs the primary action.
  case tap

  /// The tree of the design this cell reads.
  public var tree: WidgetSizeClass {
    switch self {
    case .small: return .s
    case .mediumFull: return .l
    case .mediumStrip: return .m
    case .row, .tap: return .row
    }
  }

  /// How many grid rows tall the cell is. The height ratio is fixed per family, whatever the content.
  public var heightRows: Int { self == .mediumFull ? 2 : 1 }

  /// The group boxes a cell draws at most, and the columns they sit in.
  public var groupBoxes: Int {
    switch self {
    case .mediumFull: return 6
    case .mediumStrip: return 3
    default: return 0
    }
  }

  public static let groupColumns = 3

  /// The point height of the cell in a grid of rows `unit` tall, `spacing` apart.
  public func height(unit: Double, spacing: Double) -> Double {
    Double(heightRows) * unit + Double(heightRows - 1) * spacing
  }
}

/// Which pieces of a row survive a short room (planning#1417): the highest `priority` goes first, ties from the end, and a
/// piece that is kept (`keep`, or says nothing at all) never goes. Only a name ellipsizes, so a name is never a piece.
public enum LevelFit {
  /// The pieces that fit `room`, in their own order. `widthOf` measures one piece; `spacing` is the gap between two.
  public static func fit<Piece>(
    _ pieces: [(piece: Piece, meta: WidgetNodeMeta)], room: Double, spacing: Double, widthOf: (Piece) -> Double
  ) -> [Piece] {
    var kept = Array(pieces.enumerated())
    func total() -> Double {
      kept.reduce(0) { $0 + widthOf($1.element.piece) } + spacing * Double(max(kept.count - 1, 0))
    }
    while total() > room {
      let droppable = kept.filter { $0.element.meta.priority != nil && !$0.element.meta.keep }
      // The highest number is the least important; among equals the one nearest the end goes.
      guard let victim = droppable.max(by: { lhs, rhs in
        let (a, b) = (lhs.element.meta.priority ?? 0, rhs.element.meta.priority ?? 0)
        return a == b ? lhs.offset < rhs.offset : a < b
      }) else { break }
      kept.removeAll { $0.offset == victim.offset }
    }
    return kept.map(\.element.piece)
  }

  /// How wide a text is, estimated from its length: a digit or a letter is about 0.56 of the size. The widget extension has no
  /// text measurer in the pure half; the estimate is deliberately a little wide, so a fit never overflows.
  public static func textWidth(_ text: String, points: Double) -> Double { Double(text.count) * points * 0.56 }
}
