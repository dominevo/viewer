import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The `spans` leaf: the heads of the cells on one line, the bars under them in their lanes, one address per column. The
/// measures and the packing are `DrawSpans`'.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct SpansLeaf: View {
  let spans: DrawSpans
  let head: (WidgetDraw) -> AnyView
  let inkOf: (DrawInk) -> Color
  /// How much of a bar's colour fills it.
  let fill: Double
  let landing: ((String) -> URL?)?

  private static let textPoints: CGFloat = 8
  private static let countPoints: CGFloat = 7.5
  private static let corner: CGFloat = 2.5
  private static let stripe: CGFloat = 2
  /// The room left at an end of a bar, and before its title: more after the stripe than where the bar goes on.
  private static let gap: CGFloat = 1
  private static let afterStripe: CGFloat = 5
  private static let before: CGFloat = 3

  var body: some View {
    GeometryReader { proxy in
      let column = proxy.size.width / CGFloat(max(spans.cells.count, 1))
      let packed = spans.packed(height: Double(proxy.size.height))
      ZStack(alignment: .topLeading) {
        ForEach(spans.cells.indices, id: \.self) { index in
          head(spans.cells[index].head).frame(width: column, height: CGFloat(DrawSpans.headHeight), alignment: .leading)
            .offset(x: column * CGFloat(index))
        }
        ForEach(packed.bars.indices, id: \.self) { bar(packed.bars[$0], column: column) }
        ForEach(packed.more.keys.sorted(), id: \.self) { index in
          Text(CalendarText.more(packed.more[index] ?? 0)).font(.system(size: Self.countPoints, weight: .semibold))
            .foregroundStyle(inkOf(spans.countInk)).lineLimit(1).padding(.leading, Self.before)
            .frame(width: column, height: CGFloat(DrawSpans.barHeight), alignment: .leading)
            .offset(x: column * CGFloat(index), y: CGFloat(DrawSpans.top(lane: packed.lanes - 1)))
        }
      }
      .accessibilityHidden(true)
      .overlay(alignment: .topLeading) {
        HStack(spacing: 0) {
          ForEach(spans.cells.indices, id: \.self) { touch(spans.cells[$0]).frame(width: column, height: proxy.size.height) }
        }
      }
    }
  }

  private func bar(_ placed: DrawSpans.Placed, column: CGFloat) -> some View {
    let bar = placed.bar
    let ink = inkOf(bar.ink)
    let left = bar.opens ? Self.gap : 0
    let width = column * CGFloat(bar.to - bar.from + 1) - left - (bar.closes ? Self.gap : 0)
    return Text(bar.title).font(.system(size: Self.textPoints, weight: .medium)).foregroundStyle(inkOf(spans.titleInk))
      // The letters move closer before a title is cut.
      .lineLimit(1).allowsTightening(true)
      .padding(.leading, bar.opens ? Self.afterStripe : Self.before).padding(.trailing, Self.stripe)
      .frame(width: max(width, 0), height: CGFloat(DrawSpans.barHeight), alignment: .leading)
      .background(alignment: .leading) {
        ZStack(alignment: .leading) {
          Rectangle().fill(ink.opacity(fill))
          if bar.opens { Rectangle().fill(ink).frame(width: Self.stripe) }
        }
        .clipShape(BarOutline(left: bar.opens ? Self.corner : 0, right: bar.closes ? Self.corner : 0))
      }
      .offset(x: column * CGFloat(bar.from) + left, y: CGFloat(DrawSpans.top(lane: placed.lane)))
      .widgetAccentable(bar.ink.isAccent)
  }

  /// The whole column is one place to tap, and one thing to say.
  @ViewBuilder
  private func touch(_ cell: DrawSpanCell) -> some View {
    let area = Color.clear.contentShape(Rectangle()).accessibilityElement().accessibilityLabel(cell.spoken ?? "")
    if let target = cell.link, let url = landing?(target) { Link(destination: url) { area } } else { area }
  }
}

/// A bar's outline: round only at an end that is its own.
private struct BarOutline: Shape {
  let left: CGFloat
  let right: CGFloat

  func path(in rect: CGRect) -> Path {
    Path { path in
      path.move(to: CGPoint(x: rect.minX + left, y: rect.minY))
      path.addArc(tangent1End: CGPoint(x: rect.maxX, y: rect.minY), tangent2End: CGPoint(x: rect.maxX, y: rect.maxY), radius: right)
      path.addArc(tangent1End: CGPoint(x: rect.maxX, y: rect.maxY), tangent2End: CGPoint(x: rect.minX, y: rect.maxY), radius: right)
      path.addArc(tangent1End: CGPoint(x: rect.minX, y: rect.maxY), tangent2End: CGPoint(x: rect.minX, y: rect.minY), radius: left)
      path.addArc(tangent1End: CGPoint(x: rect.minX, y: rect.minY), tangent2End: CGPoint(x: rect.maxX, y: rect.minY), radius: left)
      path.closeSubpath()
    }
  }
}
