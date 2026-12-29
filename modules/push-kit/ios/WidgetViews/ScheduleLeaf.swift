import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The two columns of a schedule: the second one is as wide as its titles, up to its share, and the first takes the rest.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
private struct ScheduleColumns: Layout {
  let gap: CGFloat

  private func side(_ subviews: Subviews, width: CGFloat) -> CGFloat {
    guard subviews.count > 1 else { return 0 }
    return min(subviews[1].sizeThatFits(.unspecified).width.rounded(.up), width * CGFloat(DrawSchedule.sideShare))
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    proposal.replacingUnspecifiedDimensions(by: CGSize(width: 160, height: 72))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let side = side(subviews, width: bounds.width)
    let main = max(0, bounds.width - (subviews.count > 1 ? side + gap : 0))
    subviews.first?.place(at: bounds.origin, proposal: ProposedViewSize(width: main, height: bounds.height))
    if subviews.count > 1 {
      subviews[1].place(at: CGPoint(x: bounds.minX + main + gap, y: bounds.minY), proposal: ProposedViewSize(width: side, height: bounds.height))
    }
  }
}

/// The `schedule` leaf: rows of one height, the time in its own column, the title on up to two lines. The sizes come from
/// `DrawSchedule`; the lock screen gives the leaf from 72 to 76 points.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct ScheduleLeaf: View {
  let schedule: DrawSchedule
  let ink: Color
  let rule: Color

  private static let gap: CGFloat = 6
  private static let timeGap: CGFloat = 4

  var body: some View {
    GeometryReader { proxy in
      let height = proxy.size.height / CGFloat(schedule.slots)
      let points = CGFloat(schedule.titlePoints(rowHeight: Double(height)))
      ScheduleColumns(gap: Self.gap) {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(schedule.rows.indices, id: \.self) { row(schedule.rows[$0], points: points).frame(height: height) }
        }
        if !schedule.side.isEmpty {
          VStack(alignment: .leading, spacing: 0) {
            ForEach(schedule.side.indices, id: \.self) { title(schedule.side[$0], weight: .regular, points: points).frame(height: height) }
          }
          .padding(.leading, Self.gap + 1)
          .frame(maxHeight: .infinity, alignment: .topLeading)
          .overlay(alignment: .leading) { Rectangle().fill(rule).frame(width: 1) }
        }
      }
    }
    .foregroundStyle(ink)
  }

  private func row(_ row: DrawScheduleRow, points: CGFloat) -> some View {
    let weight: Font.Weight = row.now ? .semibold : .regular
    return HStack(alignment: .center, spacing: Self.timeGap) {
      if let time = row.time {
        Text(time).font(.system(size: CGFloat(schedule.timePoints), weight: weight).monospacedDigit())
          .lineLimit(1).minimumScaleFactor(0.7).opacity(DrawSchedule.timeOpacity)
          .frame(width: CGFloat(schedule.timeWidth), alignment: .leading)
      }
      title(row.title, weight: weight, points: points)
    }
    .opacity(row.later ? DrawSchedule.laterOpacity : 1)
    .widgetAccentable(row.now)
    .accessibilityElement(children: .combine)
  }

  private func title(_ text: String, weight: Font.Weight, points: CGFloat) -> some View {
    Text(text).font(.system(size: points, weight: weight))
      .lineLimit(DrawSchedule.titleLines).fixedSize(horizontal: false, vertical: true)
  }
}
