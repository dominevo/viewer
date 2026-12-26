import Foundation

// The cells a level design is drawn in (planning#1417): one enum, one fixed height per family. A cell is never stretched to
// the room it is given: its content is packed from the top and the spare height stays empty below it, so a grid of cells keeps
// one rhythm whatever each device has to say.

public enum LevelCell: String, CaseIterable, Sendable {
  /// The small widget: icon, headline, name, one secondary line and the primary control.
  case small
  /// The medium tile with every group: the header, the extras (up to two) and up to six group boxes in three columns. Two grid rows tall.
  case mediumFull
  /// The medium tile in one grid row: the header and up to three group boxes.
  case mediumStrip
  /// Always two levels: the icon tile beside the name on up to two lines, then the state with the icon-only actions at its right.
  case row
  /// The compact cell: icon and name. The whole cell runs the primary action.
  case tap

  /// The tree of the design this cell reads.
  public var tree: WidgetSizeClass {
    switch self {
    case .small: return .s
    case .mediumFull, .mediumStrip: return .m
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

  /// The slot height under which the cell's top and bottom padding gives way, so its content still fits (points: a row of the
  /// 390 pt phone's Large is 77.5, a Medium's single extended row 138).
  public var tightBelow: Double {
    switch self {
    case .mediumFull: return 140
    case .small: return 0
    case .row, .tap, .mediumStrip: return 74
    }
  }
}

/// How a row cell is drawn (planning#1572).
public enum LevelRowStyle: Sendable {
  /// The Devices list.
  case standard
  /// The Devices grid's wide row and the rows of a saved grid: the same content, with the icon and the name kept off the top edge
  /// and the controls off the bottom one.
  case wide
  /// The Devices grid's narrow row: as the wide one, and the foot says the state alone, never a reading.
  case narrow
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

/// The widget frame a grid of cells is drawn in (planning#1417). The row height is DERIVED from the frame (never a constant):
/// the frame minus its top and bottom margins and the gaps between rows, shared by the rows. The mockups' frames: a Large
/// widget on a 390 pt phone is 338 x 354 (four rows of about 77.5 pt), a Medium 338 x 158 (one extended row of 138, or two
/// compact rows of 65).
public struct LevelGrid: Equatable, Sendable {
  public static let spacing = 8.0
  public static let marginTop = 10.0
  public static let marginBottom = 10.0
  public static let marginSide = 12.0
  /// What the "+N" line takes from the rows, on top of the bottom margin it sits in (planning#1572).
  public static let countFooter = 4.0
  /// What the title of a saved grid takes from the rows: its line and the gap under it.
  public static let titleHeader = 20.0

  public let width: Double
  public let height: Double
  public let columns: Int
  public let rows: Int
  /// Room kept free under the rows, beyond the bottom margin; 0 for a grid with nothing to say there.
  public let footer: Double
  /// Room taken by a title over the rows; 0 for a grid with none.
  public let header: Double

  public init(width: Double, height: Double, columns: Int, rows: Int, footer: Double = 0, header: Double = 0) {
    self.header = header
    self.width = width
    self.height = height
    self.columns = columns
    self.rows = rows
    self.footer = footer
  }

  /// The strip under the rows, the bottom margin included.
  public var footerHeight: Double { Self.marginBottom + footer }

  /// One row's height.
  public var unit: Double {
    (height - Self.marginTop - header - footerHeight - Self.spacing * Double(rows - 1)) / Double(rows)
  }

  /// The width of a cell `span` columns wide.
  public func cellWidth(span: Int = 1) -> Double {
    let column = (width - 2 * Self.marginSide - Self.spacing * Double(columns - 1)) / Double(columns)
    return column * Double(span) + Self.spacing * Double(span - 1)
  }

  /// The slot height of `cell`: its rows, never more than the grid has.
  public func cellHeight(_ cell: LevelCell) -> Double {
    let spanned = min(cell.heightRows, rows)
    return Double(spanned) * unit + Double(spanned - 1) * Self.spacing
  }
}
