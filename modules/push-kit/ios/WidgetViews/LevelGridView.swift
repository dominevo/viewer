import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The Devices widgets' body (planning#1417): the cells of a `LevelGrid` at their fixed sizes. A cell is exactly its slot's width and
/// height with its content packed from the top: nothing stretches, spare room stays empty, and the grid starts 10 pt below the
/// widget's top edge (`LevelGrid.marginTop`) with 12 pt at the sides.
struct LevelGridView: View {
  let grid: LevelGrid
  let cells: [LevelGridCell]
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

  var body: some View {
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
    .padding(.top, LevelGrid.marginTop)
    .padding(.horizontal, LevelGrid.marginSide)
    .frame(width: grid.width, height: grid.height, alignment: .topLeading)
  }
}
