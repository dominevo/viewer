import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The weather widget (planning#1733): a `WeatherFace` painted on the sky it describes. Small is now, medium adds the next six
// hours, large adds five days.

extension WeatherSky {
  var gradient: LinearGradient {
    let colours: [PaletteColor]
    switch self {
    case .clear: colours = [SkyPalette.clearTop, SkyPalette.clearBottom]
    case .clouds: colours = [SkyPalette.cloudTop, SkyPalette.cloudBottom]
    case .night: colours = [SkyPalette.nightTop, SkyPalette.nightBottom]
    }
    return LinearGradient(colors: colours.map(\.swiftUI), startPoint: .top, endPoint: .bottom)
  }
}

@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct WeatherWidgetView: View {
  let face: WeatherFace
  let size: WidgetSizeClass
  @Environment(\.widgetRenderingMode) private var renderingMode

  private static let dim = 0.75

  private var isSmall: Bool { size == .small || size == .s }
  private var isLarge: Bool { size == .large || size == .l }
  private var ink: Color { Palette.dark.onPicture.swiftUI }
  /// Where the system paints in one hue there is no sky behind the icons.
  private var look: SkyLook { renderingMode == .fullColor ? .face : .oneHue }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let problem = face.problem {
        name
        Spacer(minLength: 4)
        Text(problem).font(.system(size: 13, weight: .medium)).minimumScaleFactor(0.7)
        Spacer(minLength: 0)
      } else if isSmall {
        now
        Spacer(minLength: 0)
        sky(alignment: .leading)
      } else {
        HStack(alignment: .top, spacing: 8) {
          now
          Spacer(minLength: 0)
          sky(alignment: .trailing)
        }
        Spacer(minLength: 0)
        hours
        if isLarge {
          Spacer(minLength: 0)
          Rectangle().fill(ink.opacity(0.2)).frame(height: 1)
          Spacer(minLength: 0)
          days
        }
      }
    }
    .foregroundStyle(ink)
    .padding(.vertical, 15).padding(.horizontal, 17)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(face.spoken)
  }

  private var name: some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      Text(face.place).font(.system(size: 14, weight: .semibold)).lineLimit(1)
      if let note = face.note {
        Text(note).font(.system(size: 9.5)).opacity(Self.dim).lineLimit(1).minimumScaleFactor(0.8).layoutPriority(1)
      }
    }
  }

  private var now: some View {
    VStack(alignment: .leading, spacing: 0) {
      name
      Text(face.temperature).font(.system(size: 38, weight: .light)).lineLimit(1).frame(height: 40).widgetAccentable()
    }
  }

  private func sky(alignment: HorizontalAlignment) -> some View {
    VStack(alignment: alignment, spacing: 0) {
      icon(face.icon, side: 21)
      Text(face.words).minimumScaleFactor(0.8).frame(height: 16.25)
      if let highLow = face.highLow { Text(highLow).frame(height: 16.25) }
    }
    .font(.system(size: 12.5, weight: .medium)).lineLimit(1)
  }

  /// The place of an icon stays when there is none.
  @ViewBuilder private func icon(_ key: String?, side: CGFloat) -> some View {
    if let key { SkyGlyphView(key: key, side: side, look: look) } else { Color.clear.frame(width: side, height: side) }
  }

  private var hours: some View {
    HStack(spacing: 0) {
      ForEach(face.hours.indices, id: \.self) { index in
        let hour = face.hours[index]
        if index > 0 { Spacer(minLength: 0) }
        VStack(spacing: 4) {
          Text(hour.label).font(.system(size: 11, weight: .semibold)).opacity(Self.dim)
          icon(hour.icon, side: 21)
          Text(hour.temperature).font(.system(size: 12.5, weight: .semibold))
        }
        .lineLimit(1).fixedSize()
      }
    }
  }

  private var days: some View {
    VStack(spacing: 0) {
      ForEach(face.days.indices, id: \.self) { index in
        let day = face.days[index]
        HStack(spacing: 0) {
          Text(day.name).fontWeight(.semibold).minimumScaleFactor(0.8).frame(width: 44, alignment: .leading)
          icon(day.icon, side: 19).frame(width: 30, alignment: .leading)
          Text(day.low).opacity(Self.dim).padding(.trailing, 8).frame(width: 38, alignment: .trailing)
          WeatherBarView(bar: day.bar, oneHue: look == .oneHue)
          Text(day.high).fontWeight(.semibold).frame(width: 34, alignment: .trailing)
        }
        .font(.system(size: 13)).lineLimit(1)
        .frame(minHeight: 18, maxHeight: 24)
      }
    }
  }
}

/// A day's range on the scale of the days shown, from the cold colour to the warm one.
private struct WeatherBarView: View {
  let bar: WeatherBar?
  let oneHue: Bool

  var body: some View {
    GeometryReader { proxy in
      ZStack(alignment: .leading) {
        Capsule().fill(oneHue ? Color.white.opacity(DrawInk.trackLevel) : Color.black.opacity(0.13))
        if let bar {
          Capsule()
            .fill(
              LinearGradient(
                colors: oneHue ? [.white, .white] : [SkyPalette.cold.swiftUI, SkyPalette.warm.swiftUI], startPoint: .leading, endPoint: .trailing))
            // A day of one temperature is still a point on the scale.
            .frame(width: max(proxy.size.height, proxy.size.width * CGFloat(bar.to - bar.from)))
            .offset(x: min(proxy.size.width * CGFloat(bar.from), proxy.size.width - proxy.size.height))
        }
      }
    }
    .frame(height: 4)
  }
}
