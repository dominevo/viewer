import Foundation

// Which cells the Devices widgets put in which grid (planning#1417). Pure: the frame in, the grid and the ordered slots out.
//
//   Device         one device: Small on the small widget, the medium cell (header, extras, group boxes) on a medium or large one
//   Devices grid   one cell format per `DevicesGridFormat`, the same at both sizes (planning#1572): medium two lines of it, large four
//   Devices list   one column of Row cells: medium 2, large 4
//
// A cell never stretches: the grid fixes its width and height, and the content is packed from the top.

public enum LevelWidgetKind: String, CaseIterable, Sendable {
  case device, grid, list
}

/// The density of a SAVED grid (planning#1431), the hub's own word. The Devices widget's formats are `DevicesGridFormat`.
public enum LevelWidgetDensity: String, CaseIterable, Sendable {
  case compact, extended
}

/// The cell format of the Devices grid widget (planning#1572): what the widget's Density picks. A format is one cell shape at every
/// widget size. It is the widget's own and never read from the hub.
public enum DevicesGridFormat: CaseIterable, Sendable {
  /// "Compact": two columns of rows that say the state alone.
  case narrow
  /// "Extended": one column of rows, drawn as the Devices list draws them.
  case wide
  /// "Squares": four columns of tap cells.
  case squares

  /// The format of the value a widget has stored. The stored values are older than the formats and are never renamed: a placed
  /// widget keeps its value and gets the format that holds at least the devices it held (`extended`, two columns, is Compact;
  /// `compact`, four columns, is Squares). A value this build does not know is the default's.
  public init(stored: String) {
    switch stored {
    case "compact": self = .squares
    case "wide": self = .wide
    default: self = .narrow
    }
  }

  var columns: Int {
    switch self {
    case .narrow: return 2
    case .wide: return 1
    case .squares: return 4
    }
  }

  var cell: LevelCell { self == .squares ? .tap : .row }

  var rowStyle: LevelRowStyle {
    switch self {
    case .narrow: return .narrow
    case .wide: return .wide
    case .squares: return .standard
    }
  }
}

public enum LevelWidgetSize: Sendable {
  case small, medium, large
}

/// One cell of a grid, drawn: what it is, how many columns it spans and its draw tree.
public struct LevelGridCell {
  public let cell: LevelCell
  public let span: Int
  public let draw: WidgetDraw
  /// Where the cell sits when the layout says (a saved grid keeps its empty slots); nil: the next free place in reading order.
  public let origin: LevelGridOrigin?

  public init(cell: LevelCell, span: Int, draw: WidgetDraw, origin: LevelGridOrigin? = nil) {
    self.cell = cell
    self.span = span
    self.draw = draw
    self.origin = origin
  }
}

/// The column and row (from 0) a cell starts at.
public struct LevelGridOrigin: Equatable, Sendable {
  public let column: Int
  public let row: Int

  public init(column: Int, row: Int) {
    self.column = column
    self.row = row
  }
}

public struct LevelWidgetPlan: Equatable, Sendable {
  public let grid: LevelGrid
  /// The cell of each slot, in reading order, one per device that fits.
  public let slots: [LevelCell]
  /// How the grid's row cells are drawn.
  public let rowStyle: LevelRowStyle
  /// The picked devices the Devices grid has no place for: the widget says how many (`LevelGridView`).
  public let hidden: Int

  public var capacity: Int { slots.count }

  /// `frame` is the widget's own size (`context.displaySize`); `devices` how many are picked. `format` is the Devices grid's; the
  /// other two widgets have one look each and it changes nothing for them. It has no default: a grid that forgets it must not compile.
  public static func make(
    kind: LevelWidgetKind, format: DevicesGridFormat, size: LevelWidgetSize, frame: CGSize, devices: Int
  ) -> LevelWidgetPlan {
    let (columns, rows, cell) = shape(kind: kind, format: format, size: size)
    // A tall cell takes the rows it spans: a Device widget holds one, whatever the rows.
    let capacity = columns * (rows / min(cell.heightRows, rows))
    let hidden = kind == .grid ? max(0, devices - capacity) : 0
    let grid = LevelGrid(
      width: frame.width, height: frame.height, columns: columns, rows: rows, footer: hidden > 0 ? LevelGrid.countFooter : 0)
    return LevelWidgetPlan(
      grid: grid, slots: Array(repeating: cell, count: max(0, min(devices, capacity))), rowStyle: kind == .grid ? format.rowStyle : .standard,
      hidden: hidden)
  }

  /// The slots of a SAVED grid: columns x rows, by density and size. The hub places the grids on the same table
  /// (`GRID_PRESET_SLOTS`), so it changes only with the hub's; the Devices widget's own formats are `DevicesGridFormat`.
  public static func gridSlots(density: LevelWidgetDensity, size: LevelWidgetSize) -> (columns: Int, rows: Int) {
    switch (density, size) {
    case (.compact, .large): return (4, 4)
    case (.compact, _): return (4, 2)
    case (.extended, .large): return (2, 4)
    case (.extended, _): return (2, 1)
    }
  }

  private static func shape(kind: LevelWidgetKind, format: DevicesGridFormat, size: LevelWidgetSize) -> (columns: Int, rows: Int, cell: LevelCell) {
    switch (kind, size) {
    case (.device, .small): return (1, 1, .small)
    case (.device, .medium): return (1, 1, .mediumFull)
    case (.device, .large): return (1, 2, .mediumFull)
    case (.list, .large): return (1, 4, .row)
    case (.list, _): return (1, 2, .row)
    case (.grid, .large): return (format.columns, 4, format.cell)
    case (.grid, _): return (format.columns, 2, format.cell)
    }
  }

}
