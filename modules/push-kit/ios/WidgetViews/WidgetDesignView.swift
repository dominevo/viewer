import SwiftUI
import WidgetKit

// The one renderer of a widget design (planning#1353): three templates, four families, colours only from the shared
// palette (`Palette.generated.swift`). The extension compiles `Core` next to this folder; the layout decisions (text,
// arc fraction, role) are `WidgetContent`, tested in Core.

private extension PaletteColor {
  var swiftUI: Color { Color(.sRGB, red: red, green: green, blue: blue, opacity: 1) }
}

/// A catalog icon stroked the way the notification cells draw it: the generated path in its 24 box, 2 wide, round caps.
struct CatalogIconShape: Shape {
  let key: String

  func path(in rect: CGRect) -> Path {
    guard let cg = CatalogIcons.path(for: key) ?? CatalogIcons.path(for: ControlIcon.neutralKey) else { return Path() }
    let scale = min(rect.width, rect.height) / 24
    return Path(cg).applying(CGAffineTransform(scaleX: scale, y: scale)).offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

struct CatalogIconView: View {
  let key: String
  let side: CGFloat

  var body: some View {
    CatalogIconShape(key: key)
      .stroke(style: StrokeStyle(lineWidth: 2 * side / 24, lineCap: .round, lineJoin: .round))
      .frame(width: side, height: side)
  }
}

/// A 270 degree arc, open at the bottom; the value arc is drawn only when the gauge has a fraction.
struct GaugeArc: Shape {
  /// 0...1 of the sweep.
  let fraction: Double

  func path(in rect: CGRect) -> Path {
    let radius = min(rect.width, rect.height) / 2
    var path = Path()
    path.addArc(
      center: CGPoint(x: rect.midX, y: rect.midY), radius: radius, startAngle: .degrees(135),
      endAngle: .degrees(135 + 270 * min(max(fraction, 0), 1)), clockwise: false)
    return path
  }
}

struct WidgetDesignView: View {
  let design: WidgetDesign
  let values: WidgetDesignValues
  let family: WidgetFamily
  @Environment(\.colorScheme) private var colorScheme

  private var palette: Palette { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }
  private var content: WidgetContent { WidgetContent.make(design: design, values: values) }

  /// What the widget's container is filled with: the surface, or the category tinted over it for a lit state tile.
  static func containerColor(content: WidgetContent, scheme: ColorScheme) -> Color {
    let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
    guard content.lit else { return palette.surface.swiftUI }
    return content.role.color(in: palette).mixed(over: palette.surface, amount: litFill).swiftUI
  }

  static let litFill = 0.22
  static let litBorder = 0.55

  var body: some View {
    let content = content
    Group {
      switch family {
      case .accessoryCircular: circular(content)
      case .accessoryRectangular: rectangular(content)
      case .accessoryInline: inline(content)
      default: small(content)
      }
    }
    .widgetAccentable()
  }

  // MARK: systemSmall

  @ViewBuilder private func small(_ content: WidgetContent) -> some View {
    let accent = content.role.color(in: palette).swiftUI
    ZStack {
      if content.lit {
        RoundedRectangle(cornerRadius: 22, style: .continuous)
          .strokeBorder(content.role.color(in: palette).swiftUI.opacity(Self.litBorder), lineWidth: 1)
          .padding(-14)
      }
      if content.isGauge {
        gaugeSmall(content, accent: accent)
      } else {
        VStack(alignment: .leading, spacing: 0) {
          HStack(alignment: .top) {
            CatalogIconView(key: content.iconKey, side: 22).foregroundStyle(accent)
            Spacer(minLength: 4)
            if !content.lit {
              Text(content.title).font(.system(size: 12)).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
            }
          }
          Spacer(minLength: 2)
          if content.lit {
            Text(content.title).font(.system(size: 14, weight: .semibold)).foregroundStyle(palette.foreground.swiftUI)
              .lineLimit(2)
            Text(content.headline).font(.system(size: 13)).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
          } else {
            valueLine(content)
          }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
  }

  private func valueLine(_ content: WidgetContent) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 3) {
      Text(content.number).font(.system(size: 34, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1)
        .foregroundStyle(palette.foreground.swiftUI)
      if let unit = content.unit {
        Text(unit).font(.system(size: 16, weight: .medium)).foregroundStyle(palette.foregroundMuted.swiftUI)
      }
    }
  }

  private func gaugeSmall(_ content: WidgetContent, accent: Color) -> some View {
    VStack(spacing: 0) {
      ZStack {
        GaugeArc(fraction: 1).stroke(palette.border.swiftUI, style: StrokeStyle(lineWidth: 10, lineCap: .round))
        if let fraction = content.fraction {
          GaugeArc(fraction: fraction).stroke(accent, style: StrokeStyle(lineWidth: 10, lineCap: .round))
        }
        VStack(spacing: 0) {
          Text(content.number).font(.system(size: 22, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1)
            .foregroundStyle(palette.foreground.swiftUI)
          if let unit = content.unit {
            Text(unit).font(.system(size: 11)).foregroundStyle(palette.foregroundMuted.swiftUI)
          }
        }
        .padding(.horizontal, 20)
      }
      .padding(6)
      Text(content.title).font(.system(size: 12)).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
    }
  }

  // MARK: Accessories (the system tints them; the palette colour is the accent only)

  private func circular(_ content: WidgetContent) -> some View {
    ZStack {
      AccessoryWidgetBackground()
      if content.isGauge {
        ZStack {
          GaugeArc(fraction: 1).stroke(.secondary.opacity(0.4), style: StrokeStyle(lineWidth: 5, lineCap: .round))
          if let fraction = content.fraction {
            GaugeArc(fraction: fraction).stroke(style: StrokeStyle(lineWidth: 5, lineCap: .round))
          }
          Text(content.number).font(.system(size: 14, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1)
            .padding(.horizontal, 12)
        }
        .padding(4)
      } else if design.template == .deviceState {
        CatalogIconView(key: content.iconKey, side: 26)
      } else {
        VStack(spacing: 0) {
          Text(content.number).font(.system(size: 17, weight: .semibold)).minimumScaleFactor(0.5).lineLimit(1)
          if let unit = content.unit { Text(unit).font(.system(size: 10)).lineLimit(1) }
        }
        .padding(.horizontal, 4)
      }
    }
  }

  private func rectangular(_ content: WidgetContent) -> some View {
    VStack(alignment: .leading, spacing: 1) {
      Label {
        Text(content.title).lineLimit(1)
      } icon: {
        CatalogIconView(key: content.iconKey, side: 14)
      }
      .font(.headline)
      Text(content.headline).font(.system(size: 22, weight: .semibold)).minimumScaleFactor(0.6).lineLimit(1)
      if let fraction = content.fraction {
        ProgressView(value: fraction).progressViewStyle(.linear)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func inline(_ content: WidgetContent) -> some View {
    Text("\(content.title) · \(content.headline)")
  }
}
