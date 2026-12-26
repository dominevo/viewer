import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The corner of a watch face (planning#1628): `WidgetCorner` handed to the system, which bends the value and its label along the
// bezel, picks their fonts and paints them in the face's own colours. Only watchOS has the family.

#if os(watchOS)
  struct WidgetCornerView: View {
    let corner: WidgetCorner
    let name: String
    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
      face.widgetCurvesContent().widgetLabel { label }
    }

    @ViewBuilder private var face: some View {
      switch corner.face {
      case .text(let value):
        Text(value).font(.system(size: 26, weight: .semibold).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.5).widgetAccentable()
          .said(corner.spokenFace)
      case .icon(let key, let ink):
        CatalogIconView(key: key, side: 26).foregroundStyle(WidgetCornerPaint.color(ink)).widgetAccentable()
      }
    }

    @ViewBuilder private var label: some View {
      if let gauge = corner.gauge {
        let dial = Gauge(value: gauge.fraction) {
          Text(corner.spoken?.label ?? name)
        } currentValueLabel: {
          if case .text(let value) = corner.face { Text(value) }
        } minimumValueLabel: {
          Text(gauge.ends?.low ?? "")
        } maximumValueLabel: {
          Text(gauge.ends?.high ?? "")
        }
        // The system has both looks: a track filled up to the value, and a coloured one with a marker on it.
        if let bands = WidgetCornerPaint.bands(gauge, oneHue: renderingMode != .fullColor) {
          dial.gaugeStyle(.accessoryLinear).tint(bands).spoken(corner.spoken)
        } else {
          dial.gaugeStyle(.accessoryLinearCapacity).tint(WidgetCornerPaint.fill(gauge)).spoken(corner.spoken)
        }
      } else {
        Text(corner.label)
      }
    }
  }
#endif

/// The paints of the corner's gauge. A watch face is always dark.
enum WidgetCornerPaint {
  private static let palette = PaletteScheme.dark.palette

  static func color(_ ink: DrawInk) -> Color {
    if case .role(let role) = ink { return role.color(in: palette).swiftUI }
    return palette.foreground.swiftUI
  }

  /// The part up to the value: the gauge's ink, or its scale's colour where the value stands.
  static func fill(_ gauge: WidgetCorner.Gauge) -> Color {
    gauge.look.scale.map { $0.color(at: gauge.fraction, in: palette).swiftUI } ?? color(gauge.ink)
  }

  /// The colours of a wholly coloured gauge, nil for one filled up to the value. A band ends where the next begins.
  static func bands(_ gauge: WidgetCorner.Gauge, oneHue: Bool) -> Gradient? {
    let zones = gauge.look.zones
    if zones.isEmpty {
      guard gauge.look.coloured else { return nil }
      guard let scale = gauge.look.scale, scale.mode == .gradient else { return Gradient(colors: [fill(gauge), fill(gauge)]) }
      if oneHue { return Gradient(colors: [.white.opacity(0.5), .white]) }
      return Gradient(colors: [scale.from, scale.mid, scale.to].compactMap { $0?.color(in: palette).swiftUI })
    }
    return Gradient(
      stops: zones.enumerated().flatMap { index, zone -> [Gradient.Stop] in
        let paint = oneHue ? Color.white.opacity(DrawInk.zoneLevel(index, of: zones.count)) : zone.role.color(in: palette).swiftUI
        return [Gradient.Stop(color: paint, location: zone.from), Gradient.Stop(color: paint, location: zone.to)]
      })
  }
}
