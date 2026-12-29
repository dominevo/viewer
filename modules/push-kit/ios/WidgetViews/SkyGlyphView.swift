import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The colours of a weather icon: on a widget's own surface, on a face painted like the sky, or by opacity where the system
/// paints everything in one hue.
enum SkyLook {
  case page, face, oneHue

  func color(_ tone: SkyTone) -> Color {
    switch (self, tone) {
    case (.page, .sun): return SkyPalette.sun.swiftUI
    case (.page, .cloud): return SkyPalette.cloud.swiftUI
    case (.page, .rain): return SkyPalette.rain.swiftUI
    case (.face, .sun): return SkyPalette.faceSun.swiftUI
    case (.face, .cloud): return Palette.dark.onPicture.swiftUI
    case (.face, .rain): return SkyPalette.faceRain.swiftUI
    case (.oneHue, .cloud): return .white.opacity(DrawInk.muted.level)
    case (.oneHue, .sun), (.oneHue, .rain): return .white
    }
  }
}

private struct SkyLayerShape: Shape {
  let layer: SkyLayer

  func path(in rect: CGRect) -> Path {
    let scale = min(rect.width, rect.height) / 24
    return Path(SkyGlyph.path(layer)).applying(CGAffineTransform(scaleX: scale, y: scale)).offsetBy(dx: rect.minX, dy: rect.minY)
  }
}

/// A weather icon of the catalogue with its bodies filled, each part in its own tone.
struct SkyGlyphView: View {
  let key: String
  let side: CGFloat
  let look: SkyLook

  var body: some View {
    ZStack {
      ForEach(Array((SkyGlyph.layers(key) ?? []).enumerated()), id: \.offset) { _, layer in
        let shape = SkyLayerShape(layer: layer)
        let tone = look.color(layer.tone)
        ZStack {
          if layer.filled { shape.fill(tone) }
          shape.stroke(tone, style: StrokeStyle(lineWidth: 2 * side / 24, lineCap: .round, lineJoin: .round))
        }
        // One opacity for a body and its outline, which overlap.
        .compositingGroup()
      }
    }
    .frame(width: side, height: side)
  }
}
