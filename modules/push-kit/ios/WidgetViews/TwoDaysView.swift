import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The "Today and tomorrow" widget (planning#1732): a `TwoDaysFace` painted. Small is today alone, medium two boxes side by
// side, large two boxes one over the other with the hours.

/// The inks of the widget: the palette in full colour, one hue told apart by opacity where the system paints it.
struct TwoDaysPaint {
  let palette: Palette
  let oneHue: Bool

  var text: Color { oneHue ? .white : palette.foreground.swiftUI }
  var muted: Color { oneHue ? .white.opacity(DrawInk.muted.level) : palette.foregroundMuted.swiftUI }
  var today: Color { oneHue ? .white : palette.primary.swiftUI }
  /// A box, a step above the widget's own surface.
  var box: Color { oneHue ? .white.opacity(0.12) : (palette == .light ? palette.background : palette.surfaceHover).swiftUI }
  var sky: SkyLook { oneHue ? .oneHue : .page }
  var barFill: Double { oneHue ? WidgetSoft.fillAlpha : WidgetSoft.barAlpha(dark: palette != .light) }

  func calendar(_ hex: String?) -> Color { oneHue ? .white : hex.map { Color(dataHex: $0) } ?? palette.primary.swiftUI }
}

/// The measures of a size, in points.
struct TwoDaysScale {
  let number: CGFloat
  let allDay: CGFloat
  let row: CGFloat
  let gap: CGFloat
  /// The most rows it draws, the all-day ones included.
  let most: Int

  static let small = TwoDaysScale(number: 28, allDay: 10, row: 10.5, gap: 4, most: 3)
  static let medium = TwoDaysScale(number: 24, allDay: 9.5, row: 10, gap: 3, most: 4)
  static let large = TwoDaysScale(number: 36, allDay: 11, row: 11.5, gap: 5, most: 6)

  /// The height of a line, and from one to the next.
  var line: CGFloat { (row * 1.2).rounded(.up) + 1 }
  var pitch: CGFloat { line + gap }
}

@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct TwoDaysView: View {
  let face: TwoDaysFace
  let size: WidgetSizeClass
  /// The address of a day, on the sizes that can have links of their own.
  var landing: (String) -> URL? = { _ in nil }
  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.widgetRenderingMode) private var renderingMode

  private static let smallPadding: CGFloat = 13
  private static let outer: CGFloat = 9
  private static let between: CGFloat = 8

  private var paint: TwoDaysPaint {
    TwoDaysPaint(palette: (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette, oneHue: renderingMode != .fullColor)
  }

  var body: some View {
    Group {
      switch size {
      case .medium, .m: HStack(spacing: Self.between) { boxes { TwoDaysColumn(day: $0, note: $1, scale: .medium, paint: paint) } }.padding(Self.outer)
      case .large, .l: VStack(spacing: Self.between) { boxes { TwoDaysSplit(day: $0, note: $1, scale: .large, paint: paint) } }.padding(Self.outer)
      default:
        if let day = face.days.first {
          TwoDaysColumn(day: day, note: face.note, scale: .small, paint: paint).padding(Self.smallPadding)
            .accessibilityElement(children: .ignore).accessibilityLabel(day.spoken)
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  /// The age of what is shown stands once, in the first box.
  private func boxes(_ content: @escaping (TwoDaysDay, String?) -> some View) -> some View {
    ForEach(face.days.indices, id: \.self) { index in
      let day = face.days[index]
      let box = content(day, index == 0 ? face.note : nil)
        .padding(.vertical, 10).padding(.horizontal, 11)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(paint.box, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore).accessibilityLabel(day.spoken)
      if let url = landing(day.link) { Link(destination: url) { box } } else { box }
    }
  }
}

/// A day in a narrow box: its name and number, the weather beside them, the events under them.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
private struct TwoDaysColumn: View {
  let day: TwoDaysDay
  let note: String?
  let scale: TwoDaysScale
  let paint: TwoDaysPaint

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(alignment: .top, spacing: 4) {
        VStack(alignment: .leading, spacing: 0) {
          Text(day.name).font(.system(size: 10.5, weight: .semibold)).foregroundStyle(day.isToday ? paint.today : paint.muted)
            .lineLimit(1).minimumScaleFactor(0.8).widgetAccentable(day.isToday)
          Text(day.number).font(.system(size: scale.number, weight: .semibold)).foregroundStyle(paint.text)
            .frame(height: scale.number * 1.08)
        }
        Spacer(minLength: 0)
        VStack(alignment: .trailing, spacing: 1) {
          if let icon = day.icon { SkyGlyphView(key: icon, side: scale.number, look: paint.sky) }
          TwoDaysTemperatures(day: day, strong: 11.5, points: 10, paint: paint)
        }
        .fixedSize()
      }
      TwoDaysEvents(day: day, note: note, scale: scale, paint: paint)
    }
  }
}

/// A day in a wide box: the weather with its hours on the left, the events on the right.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
private struct TwoDaysSplit: View {
  let day: TwoDaysDay
  let note: String?
  let scale: TwoDaysScale
  let paint: TwoDaysPaint

  private static let left: CGFloat = 112

  var body: some View {
    HStack(alignment: .top, spacing: 14) {
      VStack(alignment: .leading, spacing: 1) {
        Text(day.name).font(.system(size: 11.5, weight: .semibold)).foregroundStyle(day.isToday ? paint.today : paint.muted)
          .lineLimit(1).minimumScaleFactor(0.8).widgetAccentable(day.isToday)
        HStack(spacing: 0) {
          Text(day.number).font(.system(size: scale.number, weight: .semibold)).foregroundStyle(paint.text).frame(height: scale.number * 1.1)
          Spacer(minLength: 0)
          if let icon = day.icon { SkyGlyphView(key: icon, side: 34, look: paint.sky) }
        }
        TwoDaysTemperatures(day: day, strong: 13, points: 11, paint: paint)
        if !day.hours.isEmpty { hours.padding(.top, 9) }
      }
      .frame(width: Self.left)
      TwoDaysEvents(day: day, note: note, scale: scale, paint: paint)
    }
  }

  private var hours: some View {
    HStack(spacing: 0) {
      ForEach(day.hours.indices, id: \.self) { index in
        let hour = day.hours[index]
        if index > 0 { Spacer(minLength: 0) }
        VStack(spacing: 1) {
          Text(hour.label).foregroundStyle(paint.muted)
          if let icon = hour.icon { SkyGlyphView(key: icon, side: 15, look: paint.sky) } else { Color.clear.frame(width: 15, height: 15) }
          Text(hour.temperature).foregroundStyle(paint.text)
        }
        .font(.system(size: 9.5).monospacedDigit()).lineLimit(1).fixedSize()
      }
    }
  }
}

/// "8° 2° / 9°": now, where it is known, and the range of the day.
private struct TwoDaysTemperatures: View {
  let day: TwoDaysDay
  let strong: CGFloat
  let points: CGFloat
  let paint: TwoDaysPaint

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 3) {
      if let now = day.now { Text(now).font(.system(size: strong, weight: .bold)).foregroundStyle(paint.text) }
      if let range = day.range { Text(range).font(.system(size: points)).foregroundStyle(paint.muted) }
    }
    .lineLimit(1)
  }
}

/// The events of a day, as many as the height holds.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
private struct TwoDaysEvents: View {
  let day: TwoDaysDay
  let note: String?
  let scale: TwoDaysScale
  let paint: TwoDaysPaint

  private static let stripe: CGFloat = 2.5
  /// The line of the count, and of the age.
  private static let small: CGFloat = 12.5

  private func rows(in height: CGFloat) -> Int { max(0, Int((height + scale.gap) / scale.pitch)) }
  private func fitted(in height: CGFloat) -> TwoDaysDay.Fitted {
    day.fitted(most: scale.most, lines: rows(in: height), counted: rows(in: height - Self.small))
  }

  var body: some View {
    GeometryReader { proxy in
      let whole = fitted(in: proxy.size.height)
      let noted = fitted(in: proxy.size.height - Self.small)
      // No event gives way to the word on the hub's.
      let note = note ?? (noted.more == whole.more ? day.unread : nil)
      let fitted = note == nil ? whole : noted
      VStack(alignment: .leading, spacing: 0) {
        if let empty = day.empty {
          Text(empty).font(.system(size: scale.row)).foregroundStyle(paint.muted).lineLimit(3).minimumScaleFactor(0.85)
        }
        VStack(alignment: .leading, spacing: scale.gap) {
          ForEach(fitted.allDay.indices, id: \.self) { allDay(fitted.allDay[$0]) }
          ForEach(fitted.timed.indices, id: \.self) { timed(fitted.timed[$0]) }
        }
        if fitted.more > 0 {
          Text(CalendarText.more(fitted.more)).font(.system(size: 9.5, weight: .semibold)).foregroundStyle(paint.muted)
            .padding(.leading, 7).padding(.top, 2)
        }
        if let note {
          Spacer(minLength: 0)
          Text(note).font(.system(size: 9.5)).foregroundStyle(paint.muted).lineLimit(1).minimumScaleFactor(0.7)
        }
      }
      .frame(width: proxy.size.width, height: proxy.size.height, alignment: .topLeading)
    }
  }

  private func allDay(_ row: TwoDaysRow) -> some View {
    let colour = paint.calendar(row.colorHex)
    return Text(row.title).font(.system(size: scale.allDay, weight: .medium)).foregroundStyle(paint.text).lineLimit(1).allowsTightening(true)
      .padding(.leading, 7).padding(.trailing, 6)
      .frame(maxWidth: .infinity, minHeight: scale.line, maxHeight: scale.line, alignment: .leading)
      .background(alignment: .leading) {
        ZStack(alignment: .leading) {
          Rectangle().fill(colour.opacity(paint.barFill))
          Rectangle().fill(colour).frame(width: Self.stripe)
        }
        .clipShape(RoundedRectangle(cornerRadius: 3, style: .continuous))
      }
  }

  private func timed(_ row: TwoDaysRow) -> some View {
    HStack(spacing: 5) {
      Capsule().fill(paint.calendar(row.colorHex)).frame(width: Self.stripe, height: scale.row)
      Text(row.time ?? "").font(.system(size: scale.row).monospacedDigit()).foregroundStyle(paint.muted).fixedSize()
      Text(row.title).font(.system(size: scale.row, weight: .medium)).foregroundStyle(paint.text).allowsTightening(true)
    }
    .lineLimit(1)
    .frame(height: scale.line)
  }
}
