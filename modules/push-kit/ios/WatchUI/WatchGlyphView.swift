import SwiftUI

/// The two-state glyph of a device (planning#1382), drawn from what `WatchGlyph.paint` decided: a solid tone disc, an
/// outline ring, or a dashed ring, the catalog icon inside, a spinner while the hub has not confirmed a tap, a lock
/// badge for a guarded device. Colours come from the generated palette through `WatchGlyph.colors`, the icon from the
/// generated catalog; this view owns no colour or symbol of its own.
struct WatchGlyphView: View {
  let paint: WatchGlyphPaint
  var side: CGFloat = 36
  @Environment(\.accessibilityReduceMotion) private var reduceMotion
  @State private var turning = false
  @State private var pulsing = false

  private var ringWidth: CGFloat { max(2, side / 14) }

  var body: some View {
    let colors = WatchGlyph.colors(of: paint, in: WatchPalette.palette)
    let ink = WatchPalette.color(colors.ink)
    ZStack {
      if let background = colors.background { Circle().fill(WatchPalette.color(background)) }
      if let ring = colors.ring {
        Circle()
          .strokeBorder(
            WatchPalette.color(ring),
            style: StrokeStyle(lineWidth: ringWidth, dash: paint.fill == .dashed ? [side / 9, side / 9] : []))
      }
      CatalogGlyph(key: paint.icon, side: side * 0.5)
        .foregroundStyle(ink)
        .opacity(paint.spinner ? 0.35 : (paint.motion == .pulse && pulsing ? 0.45 : 1))
        .rotationEffect(.degrees(paint.motion == .spin && turning ? 360 : 0))
      if paint.spinner {
        ProgressView().progressViewStyle(.circular).tint(ink).scaleEffect(side / 40)
      }
    }
    .frame(width: side, height: side)
    .overlay(alignment: .bottomTrailing) { if paint.badge != nil { badge } }
    .onAppear { animate() }
    .onChange(of: paint.motion) { animate() }
  }

  private var badge: some View {
    let size = side * 0.36
    return ZStack {
      Circle().fill(WatchPalette.foreground)
      CatalogGlyph(key: "lock", side: size * 0.62).foregroundStyle(WatchPalette.background)
    }
    .frame(width: size, height: size)
    .overlay(Circle().strokeBorder(WatchPalette.background, lineWidth: 1.5))
    .offset(x: side * 0.06, y: side * 0.06)
  }

  private func animate() {
    guard !reduceMotion else { return }
    switch paint.motion {
    case .spin:
      turning = false
      withAnimation(.linear(duration: 2.4).repeatForever(autoreverses: false)) { turning = true }
    case .pulse:
      pulsing = false
      withAnimation(.easeInOut(duration: 1).repeatForever(autoreverses: true)) { pulsing = true }
    case .none:
      turning = false
      pulsing = false
    }
  }
}
