import Foundation

// Which cells the Devices widgets put in which grid (planning#1417). Pure: the frame in, the grid and the ordered slots out.
//
//   Device         one device: Small on the small widget, the medium cell (header, extras, group boxes) on a medium or large one
//   Devices grid   Extended: medium 2 columns x 1 row of Small, large 2 x 4 of Row. Compact: medium 4 x 2, large 4 x 4 tap cells
//   Devices list   one column of Row cells: medium 2, large 4
//
// A cell never stretches: the grid fixes its width and height, and the content is packed from the top.

public enum LevelWidgetKind: String, CaseIterable, Sendable {
  case device, grid, list
}

public enum LevelWidgetDensity: String, CaseIterable, Sendable {
  case compact, extended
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

  public var capacity: Int { slots.count }

  /// `frame` is the widget's own size (`context.displaySize`); `devices` how many are picked.
  public static func make(kind: LevelWidgetKind, density: LevelWidgetDensity, size: LevelWidgetSize, frame: CGSize, devices: Int) -> LevelWidgetPlan {
    let (columns, rows, cell) = shape(kind: kind, density: density, size: size)
    let grid = LevelGrid(width: frame.width, height: frame.height, columns: columns, rows: rows)
    // A tall cell takes the rows it spans: a Device widget holds one, whatever the rows.
    let capacity = columns * (rows / min(cell.heightRows, rows))
    return LevelWidgetPlan(grid: grid, slots: Array(repeating: cell, count: max(0, min(devices, capacity))))
  }

  /// The slots of the grid widget: columns x rows, by density and size (the saved grids' own slot table).
  public static func gridSlots(density: LevelWidgetDensity, size: LevelWidgetSize) -> (columns: Int, rows: Int) {
    switch (density, size) {
    case (.compact, .large): return (4, 4)
    case (.compact, _): return (4, 2)
    case (.extended, .large): return (2, 4)
    case (.extended, _): return (2, 1)
    }
  }

  private static func shape(kind: LevelWidgetKind, density: LevelWidgetDensity, size: LevelWidgetSize) -> (columns: Int, rows: Int, cell: LevelCell) {
    switch (kind, size) {
    case (.device, .small): return (1, 1, .small)
    case (.device, .medium): return (1, 1, .mediumFull)
    case (.device, .large): return (1, 2, .mediumFull)
    case (.list, .large): return (1, 4, .row)
    case (.list, _): return (1, 2, .row)
    case (.grid, _):
      let slots = gridSlots(density: density, size: size)
      return (slots.columns, slots.rows, density == .compact ? .tap : (size == .large ? .row : .small))
    }
  }

}
