import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The Devices widgets' body (planning#1417): the cells of a `LevelGrid` at their fixed sizes. A cell is exactly its slot's width and
/// height with its content packed from the top: nothing stretches, spare room stays empty, and the grid starts 10 pt below the
/// widget's top edge (`LevelGrid.marginTop`) with 12 pt at the sides.
@available(iOS 16.0, *)
struct LevelGridView: View {
  let grid: LevelGrid
  let cells: [LevelGridCell]
  /// How many picked devices have no place: said as "+N" in the strip under the rows (planning#1572), never over a cell. No
  /// default: a view that is not told must not compile.
  let hidden: Int
  /// The title of a saved grid, in the grid's `header` room; nil for none.
  var title: String?
  /// What a `button` node does, as `WidgetDrawView` asks it.
  var action: (WidgetAction, WidgetCommand?, AnyView) -> AnyView = { _, _, child in child }

  /// The cells in reading order, rows packed across the columns.
  private var lines: [[LevelGridCell]] {
    var out: [[LevelGridCell]] = []
    var used = 0
    for cell in cells {
      if out.isEmpty || used + cell.span > grid.columns {
        out.append([])
        used = 0
      }
      out[out.count - 1].append(cell)
      used += cell.span
    }
    return Array(out.prefix(grid.rows))
  }

  /// A saved grid says where each cell sits: every row of the grid is drawn, an empty slot keeps its place.
  private var placed: Bool { !cells.isEmpty && cells.allSatisfy { $0.origin != nil } }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let title { heading(title) }
      if placed { placedRows } else { flowRows }
    }
    .padding(.top, LevelGrid.marginTop)
    .padding(.horizontal, LevelGrid.marginSide)
    .frame(width: grid.width, height: grid.height, alignment: .topLeading)
    .overlay(alignment: .bottom) { if hidden > 0 { count } }
  }

  private func heading(_ title: String) -> some View {
    WidgetDrawView(draw: .text(title, size: .s, weight: .semibold, ink: .foreground, lines: 1, shrink: false))
      .frame(height: grid.header, alignment: .top)
      .padding(.horizontal, 2)
      .accessibilityAddTraits(.isHeader)
  }

  private var count: some View {
    WidgetDrawView(draw: .text("+\(hidden)", size: .xs, weight: .semibold, ink: .muted, lines: 1, shrink: false))
      .frame(height: grid.footerHeight)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(WidgetText.devicesMore(hidden))
  }

  /// Row by row, column by column: a cell where one starts, a blank slot where none does, nothing where a wide cell covers.
  private var placedRows: some View {
    VStack(alignment: .leading, spacing: LevelGrid.spacing) {
      ForEach(0..<grid.rows, id: \.self) { row in
        HStack(alignment: .top, spacing: LevelGrid.spacing) {
          ForEach(Self.placedColumns(cells, columns: grid.columns, row: row), id: \.column) { slot in
            if let item = slot.cell {
              WidgetDrawView(draw: item.draw, action: action)
                .frame(width: grid.cellWidth(span: item.span), height: grid.cellHeight(item.cell), alignment: .top)
            } else {
              Color.clear.frame(width: grid.cellWidth(), height: grid.unit)
            }
          }
        }
      }
    }
  }

  /// One row of a saved grid: a cell where one starts, a blank where none does; the column a wide cell covers is not listed.
  static func placedColumns(_ cells: [LevelGridCell], columns: Int, row: Int) -> [(column: Int, cell: LevelGridCell?)] {
    var out: [(column: Int, cell: LevelGridCell?)] = []
    var column = 0
    while column < columns {
      let item = cells.first { $0.origin == LevelGridOrigin(column: column, row: row) }
      out.append((column, item))
      column += max(item?.span ?? 1, 1)
    }
    return out
  }

  private var flowRows: some View {
    VStack(alignment: .leading, spacing: LevelGrid.spacing) {
      ForEach(lines.indices, id: \.self) { row in
        HStack(alignment: .top, spacing: LevelGrid.spacing) {
          ForEach(lines[row].indices, id: \.self) { column in
            let item = lines[row][column]
            WidgetDrawView(draw: item.draw, action: action)
              .frame(width: grid.cellWidth(span: item.span), height: grid.cellHeight(item.cell), alignment: .top)
          }
        }
      }
    }
  }
}
