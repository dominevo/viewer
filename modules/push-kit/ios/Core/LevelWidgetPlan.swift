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

  public init(cell: LevelCell, span: Int, draw: WidgetDraw) {
    self.cell = cell
    self.span = span
    self.draw = draw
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

  private static func shape(kind: LevelWidgetKind, density: LevelWidgetDensity, size: LevelWidgetSize) -> (columns: Int, rows: Int, cell: LevelCell) {
    switch (kind, size) {
    case (.device, .small): return (1, 1, .small)
    case (.device, .medium): return (1, 1, .mediumFull)
    case (.device, .large): return (1, 2, .mediumFull)
    case (.list, .large): return (1, 4, .row)
    case (.list, _): return (1, 2, .row)
    case (.grid, .large): return density == .compact ? (4, 4, .tap) : (2, 4, .row)
    case (.grid, _): return density == .compact ? (4, 2, .tap) : (2, 1, .small)
    }
  }

}
