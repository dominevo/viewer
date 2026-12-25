import Foundation

/// The edges everything under the picture shares (planning#1499): the header, the strip, and the two panels below it.
public enum PanelMargins {
  /// Left and right, and under the last row on the card.
  public static let side: Double = 14
  /// Between the strip and the first row.
  public static let top: Double = 4
  /// What a panel leaves under its last row: with the room the sizing already keeps under the last part, the side margin.
  public static let belowLastRow: Double = side - ContentSizing.bottomPadding
  /// Above and below a panel's rows.
  public static let vertical: Double = top + belowLastRow
}

/// The wrapping grid of the control cells under the tile strip: how many columns fit, how tall it gets.
/// Pure arithmetic, so the extension's height can be computed before any layout pass runs.
public enum ControlGrid {
  public static let columnGap: Double = 10
  public static let rowGap: Double = 6
  /// The row height at the default text size; the view scales it with Dynamic Type and passes the result in.
  public static let rowHeight: Double = 64
  /// A scaled row never grows past this many times the default, so the grid stays inside the notification.
  public static let maxRowScale: Double = 1.6

  /// `scaled` is the row height after Dynamic Type; never below the default, never above the cap.
  public static func clampedRowHeight(scaled: Double) -> Double {
    min(max(scaled, rowHeight), rowHeight * maxRowScale)
  }

  /// Always two columns: a label gets room for up to three lines instead of a third cell squeezing it to one.
  public static let columnCount = 2

  public static func columns(width: Double) -> Int { columnCount }

  /// Width of one cell: the columns share the usable width after the gaps.
  public static func cellWidth(width: Double, columns: Int) -> Double {
    let usable = width - 2 * PanelMargins.side - columnGap * Double(columns - 1)
    return max(0, usable / Double(columns))
  }

  /// The height of each row when a cell's own text may need more than the base row (planning#1382: the whole name is
  /// shown, never cut): a row is as tall as its tallest cell, never below `minimum`. `cellHeights` is in cell order.
  public static func rowHeights(
    cellHeights: [Double], width: Double, minimum: Double, columns: Int = ControlGrid.columnCount
  ) -> [Double] {
    let perRow = columns
    return stride(from: 0, to: cellHeights.count, by: perRow).map { start in
      max(minimum, cellHeights[start..<min(start + perRow, cellHeights.count)].max() ?? minimum)
    }
  }

  /// Where each cell goes, in cell order, for rows of the given heights. The device grid and the review panel's objects
  /// are both laid out by this, which is what keeps their edges and gaps the same.
  public static func cellFrames(
    rowHeights: [Double], count: Int, width: Double, columns: Int = ControlGrid.columnCount, top: Double = PanelMargins.top
  ) -> [ReviewRect] {
    let cell = cellWidth(width: width, columns: columns)
    let tops = rowHeights.indices.map { top + rowHeights[..<$0].reduce(0, +) + Double($0) * rowGap }
    return (0..<count).map { index in
      ReviewRect(
        x: PanelMargins.side + Double(index % columns) * (cell + columnGap), y: tops[index / columns], width: cell,
        height: rowHeights[index / columns])
    }
  }

  /// Height of a grid whose rows have the given heights; 0 when there are none.
  public static func height(rowHeights: [Double]) -> Double {
    guard !rowHeights.isEmpty else { return 0 }
    return rowHeights.reduce(0, +) + Double(rowHeights.count - 1) * rowGap + PanelMargins.vertical
  }

  /// One block across the whole of a panel `height` tall, inside its margins: the placeholder of either panel.
  public static func blockFrame(width: Double, height: Double) -> ReviewRect {
    ReviewRect(x: PanelMargins.side, y: PanelMargins.top, width: cellWidth(width: width, columns: 1), height: max(0, height - PanelMargins.vertical))
  }

  /// The line under the cells (or alone, when there are none) is this tall.
  public static let messageLineHeight: Double = 18

  /// What the line adds to the grid: the margin under the last row moves below it.
  public static func messageHeight(shown: Bool, hasCells: Bool) -> Double {
    guard shown else { return 0 }
    return messageLineHeight + (hasCells ? PanelMargins.top : PanelMargins.vertical)
  }

  /// Where the line starts, under a grid of `gridHeight` (0 without cells).
  public static func messageTop(gridHeight: Double) -> Double {
    gridHeight > 0 ? gridHeight - PanelMargins.belowLastRow + PanelMargins.top : PanelMargins.top
  }

  /// Height of the grid for `count` cells; 0 when there are none (the grid is hidden then).
  public static func height(count: Int, width: Double, rowHeight: Double = ControlGrid.rowHeight) -> Double {
    guard count > 0 else { return 0 }
    let rows = (count + columns(width: width) - 1) / columns(width: width)
    return Double(rows) * rowHeight + Double(rows - 1) * rowGap + PanelMargins.vertical
  }
}

/// Whether a cell reads as engaged, and whether the control is security-sensitive. Which icon it draws is
/// `ControlIcon`'s: the glyph is the hub's, only its tint is decided here.
public enum ControlGlyph {
  /// Device states that read as "engaged": the glyph is filled for these, outlined for the rest.
  public static let activeStates: Set<String> = ["on", "open", "unlocked", "active"]

  public static func isActive(state: String?) -> Bool { state.map(activeStates.contains) ?? false }
}

/// Whether the device is locked, from what the keychain answered for an item that is readable only while it is
/// unlocked. An extension has no `UIApplication.isProtectedDataAvailable`; this is the probe that is left.
public enum DeviceLock {
  /// `errSecSuccess` (0) and `errSecDuplicateItem` (-25299): readable, so unlocked. `errSecInteractionNotAllowed`
  /// (-25308): locked. Anything else says nothing, and is read as unlocked: the double tap still guards the run.
  public static func isLocked(keychainStatus: Int32) -> Bool { keychainStatus == -25308 }

  /// The strict reading, for a button that must not run on a locked phone and has no second tap to guard it: only an item
  /// that was read, or was there already, proves the phone unlocked.
  public static func isProvenUnlocked(keychainStatus: Int32) -> Bool { keychainStatus == 0 || keychainStatus == -25299 }
}

/// What a tap on a cell does before the arm / run path.
public enum ControlTap {
  public enum Decision: Equatable {
    case openApp
    case proceed
  }

  /// A guarded control on a locked phone is the app's to run (its unlock is the check); the rest goes on to arm / run.
  public static func decide(guarded: Bool, locked: Bool) -> Decision { guarded && locked ? .openApp : .proceed }
}
