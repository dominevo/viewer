import ImageIO
import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The Live Activity's layouts, style "time line" (planning#1596): the card (one run), the list (two or three), the Island's
// parts and the Watch's card. They paint a `LiveLook` (Core, tested), which decided every word and which figure moves.
// Icons are the generated catalog, colours the generated palette, sizes the widgets' scale. A Live Activity has no network and
// no running code: only `Text(timerInterval:)` and `ProgressView(timerInterval:)` move, because iOS draws them.

extension LiveLook.Emphasis {
  func ink(_ palette: Palette) -> Color {
    switch self {
    case .plain: return palette.foreground.swiftUI
    case .accent: return palette.accentInk.swiftUI
    case .success: return palette.success.swiftUI
    case .warning: return palette.warning.swiftUI
    case .danger: return palette.danger.swiftUI
    }
  }
}

/// What the views need from outside: the look, the colours, the picture's file.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LivePaint {
  let look: LiveLook
  let palette: Palette
  /// The poster, once the app has stored it; the icon until then.
  var picture: URL?

  var fill: Color { look.tone.isMuted ? track : look.tone.fillPair(in: palette).fill.swiftUI }
  var onFill: Color { look.tone.isMuted ? palette.foreground.swiftUI : look.tone.fillPair(in: palette).on.swiftUI }
  /// The tone as an ink on the card's own surface.
  var ink: Color {
    switch look.tone {
    case .primary: return palette.accentInk.swiftUI
    default: return look.tone.color(in: palette).swiftUI
    }
  }
  var track: Color { palette.liveNeutral }
}

extension Palette {
  /// The widgets' neutral fill (`WidgetDesignView`): in light the generated one is dark, so the border is used.
  fileprivate var liveNeutral: Color { (self == .light ? border : neutralFill).swiftUI }
}

extension GlyphTone {
  fileprivate var isMuted: Bool { self == .muted }
}

// MARK: Parts

/// The rounded tile with the device's icon, or the poster.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveTile: View {
  let paint: LivePaint
  let side: CGFloat

  var body: some View {
    if let poster = LivePoster.image(paint.picture, pixels: side * 3) {
      Image(decorative: poster, scale: 3).resizable().scaledToFill().frame(width: side, height: side * 1.32)
        .clipShape(RoundedRectangle(cornerRadius: side * 0.18, style: .continuous))
    } else {
      CatalogIconView(key: paint.look.icon, side: side * 0.55).foregroundStyle(paint.onFill)
        .frame(width: side, height: side)
        .background(paint.fill, in: RoundedRectangle(cornerRadius: side * 0.26, style: .continuous))
    }
  }
}

enum LivePoster {
  /// Decoded at the size it is drawn: iOS may refuse an activity whose picture is larger than its place.
  static func image(_ file: URL?, pixels: CGFloat) -> CGImage? {
    guard let file, let source = CGImageSourceCreateWithURL(file as CFURL, nil) else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: Int(pixels * 1.4),
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }
}

/// A figure that moves by itself. A timer text asks for all the width it is offered, so it is laid over a hidden text of the
/// widest value it can reach.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveFigure: View {
  let figure: LiveLook.Figure
  let now: Date
  var alignment: Alignment = .trailing
  /// A fixed figure keeps its size; only the compact Island may shrink one that does not fit.
  var shrinks = false

  var body: some View {
    switch figure {
    case .text(let text): Text(text).lineLimit(1).minimumScaleFactor(shrinks ? 0.7 : 1).fixedSize(horizontal: !shrinks, vertical: false)
    case .countdown(let from, let to):
      timer(Text(timerInterval: min(from, to)...to, countsDown: true), widest: to.timeIntervalSince(now) < 3600 ? "00:00" : "0:00:00")
    case .elapsed(let since):
      // It may pass the hour without a push: room for the longer form from the start of the last ten minutes.
      timer(
        Text(timerInterval: since...since.addingTimeInterval(LiveLook.elapsedLimit), countsDown: false),
        widest: now.timeIntervalSince(since) < 3000 ? "00:00" : "0:00:00")
    }
  }

  private func timer(_ text: Text, widest: String) -> some View {
    Text(widest).monospacedDigit().lineLimit(1).hidden()
      .overlay(alignment: alignment) {
        text.monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
          .multilineTextAlignment(alignment == .trailing ? .trailing : .leading)
      }
  }
}

/// The bar. Time is drawn by the system's own progress view, the only one that moves without a push; a measured fraction is a
/// capsule of the same height.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveBar: View {
  let paint: LivePaint
  let now: Date
  var height: CGFloat = 7

  var body: some View {
    switch paint.look.bar {
    case .none: EmptyView()
    case .fraction(let value): capsule(value)
    case .time(let from, let to):
      #if os(macOS)
        // The render tests' stand-in: `ImageRenderer` cannot draw the native progress view on the Mac.
        capsule(min(max(now.timeIntervalSince(from) / max(1, to.timeIntervalSince(from)), 0), 1))
      #else
        ProgressView(timerInterval: from...to, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
          .progressViewStyle(.linear).tint(paint.fill)
          // The system's bar is 4 pt high and takes no height of its own.
          .scaleEffect(x: 1, y: height / 4, anchor: .center).frame(height: height)
          .clipShape(Capsule())
      #endif
    }
  }

  private func capsule(_ value: Double) -> some View {
    GeometryReader { box in
      ZStack(alignment: .leading) {
        Capsule().fill(paint.track)
        Capsule().fill(paint.fill).frame(width: max(height, box.size.width * CGFloat(value)))
      }
    }
    .frame(height: height)
  }
}

/// The Island's smallest form: a ring while the end or a fraction is known, else the icon.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveRing: View {
  let paint: LivePaint
  let now: Date
  var side: CGFloat = 20

  var body: some View {
    switch paint.look.bar {
    case .none: CatalogIconView(key: paint.look.icon, side: side * 0.95).foregroundStyle(paint.ink)
    case .fraction(let value): ring(value)
    case .time(let from, let to):
      #if os(macOS)
        ring(min(max(now.timeIntervalSince(from) / max(1, to.timeIntervalSince(from)), 0), 1))
      #else
        ProgressView(timerInterval: from...to, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
          .progressViewStyle(.circular).tint(paint.fill).frame(width: side, height: side)
      #endif
    }
  }

  private func ring(_ value: Double) -> some View {
    ZStack {
      Circle().stroke(paint.track, lineWidth: side * 0.17)
      GaugeRing(fraction: value).stroke(paint.fill, style: StrokeStyle(lineWidth: side * 0.17, lineCap: .round))
    }
    .padding(side * 0.085).frame(width: side, height: side)
  }
}

// MARK: Lock Screen

/// One run: tile, name, big time, bar, start and end.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveTimeCard: View {
  let paint: LivePaint
  let now: Date

  private var look: LiveLook { paint.look }
  private var palette: Palette { paint.palette }

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .center, spacing: 12) {
        LiveTile(paint: paint, side: 40)
        VStack(alignment: .leading, spacing: 1) {
          Text(look.title).font(.headline).foregroundStyle(palette.foreground.swiftUI).lineLimit(1)
          if let subtitle = look.subtitle {
            Text(subtitle).font(.subheadline).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        VStack(alignment: .trailing, spacing: 0) {
          LiveFigure(figure: look.figure, now: now)
            .font(look.figureIsLarge ? .system(.title, design: .default).weight(.semibold) : .headline)
            .foregroundStyle(look.figureEmphasis.ink(palette))
          if let caption = look.caption {
            Text(caption).font(.caption).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
          }
        }
        .layoutPriority(1)
      }
      if look.bar != .none { LiveBar(paint: paint, now: now) }
      if look.footStart != nil || look.footEnd != nil {
        HStack(spacing: 8) {
          Text(look.footStart ?? "").foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
          Spacer(minLength: 0)
          Text(look.footEnd ?? "").fontWeight(.semibold).foregroundStyle(paint.ink).lineLimit(1).layoutPriority(1)
        }
        .font(.footnote)
      }
      if let note = look.note {
        VStack(alignment: .leading, spacing: 8) {
          if look.bar == .none { Rectangle().fill(palette.border.swiftUI).frame(height: 1) }
          Text(note).font(.footnote).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
        }
      }
    }
    .padding(.horizontal, 14).padding(.vertical, 13)
    .dynamicTypeSize(...DynamicTypeSize.xxLarge)
  }
}

/// Two or three runs in one card, and how many more there are.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveListCard: View {
  let rows: [LivePaint]
  /// "+2 more", already worded.
  let more: String?
  let palette: Palette
  let now: Date

  var body: some View {
    VStack(alignment: .leading, spacing: rows.count > 2 ? 7 : 11) {
      ForEach(rows.indices, id: \.self) { index in LiveRow(paint: rows[index], now: now) }
      if let more {
        Text(more).font(.caption).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1).frame(maxWidth: .infinity, alignment: .trailing)
      }
    }
    .padding(.horizontal, 14).padding(.vertical, more != nil && rows.count > 2 ? 8 : 12)
    // Three rows have 160 pt: larger text would lose the last one.
    .dynamicTypeSize(...(rows.count > 2 ? DynamicTypeSize.large : DynamicTypeSize.xxLarge))
  }
}

@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveRow: View {
  let paint: LivePaint
  let now: Date

  private var look: LiveLook { paint.look }
  private var palette: Palette { paint.palette }

  var body: some View {
    HStack(alignment: .center, spacing: 10) {
      LiveTile(paint: LivePaint(look: look, palette: palette), side: 32)
      VStack(alignment: .leading, spacing: 5) {
        LiveNameLine(paint: paint, title: .subheadline.weight(.semibold), subtitle: .footnote)
        if look.bar != .none { LiveBar(paint: paint, now: now, height: 4) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      VStack(alignment: .trailing, spacing: 0) {
        LiveFigure(figure: look.figure, now: now).font(.subheadline.weight(.semibold))
          .foregroundStyle(look.figureEmphasis.ink(palette))
        if let caption = look.rowCaption {
          Text(caption).font(.caption2).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
        }
      }
      // One width for every row, so the bars end at the same place.
      .frame(minWidth: 68, alignment: .trailing).layoutPriority(1)
    }
  }
}

/// "Washing machine  Spinning": the name keeps its room; the rest is cut, and left out where only a sliver would show.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveNameLine: View {
  let paint: LivePaint
  let title: Font
  let subtitle: Font

  var body: some View {
    let name = Text(paint.look.shortTitle).font(title).foregroundStyle(paint.palette.foreground.swiftUI).lineLimit(1)
    if let line = paint.look.shortSubtitle {
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          name.layoutPriority(1)
          Text(line).font(subtitle).foregroundStyle(paint.palette.foregroundMuted.swiftUI).lineLimit(1)
            .frame(minWidth: 40, idealWidth: 40, maxWidth: .infinity, alignment: .leading)
        }
        name
      }
    } else {
      name
    }
  }
}

/// What a card that cannot be read says: something runs, open the app.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveUnreadableCard: View {
  let palette: Palette

  var body: some View {
    let words = LiveWords()
    HStack(spacing: 12) {
      CatalogIconView(key: "house", side: 22).foregroundStyle(palette.foreground.swiftUI).frame(width: 40, height: 40)
        .background(palette.liveNeutral, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
      VStack(alignment: .leading, spacing: 1) {
        Text(words.text("unreadable")).font(.headline).foregroundStyle(palette.foreground.swiftUI).lineLimit(2)
        Text(words.text("openApp")).font(.subheadline).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
      }
      Spacer(minLength: 0)
    }
    .padding(14).dynamicTypeSize(...DynamicTypeSize.xxLarge)
  }
}

// MARK: Island

@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveCompactLeading: View {
  let paint: LivePaint
  var body: some View { CatalogIconView(key: paint.look.icon, side: 20).foregroundStyle(paint.ink).padding(.leading, 2) }
}

@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveCompactTrailing: View {
  let paint: LivePaint
  let now: Date

  var body: some View {
    let emphasis = paint.look.figureEmphasis
    LiveFigure(figure: paint.look.compactFigure(now: now), now: now, shrinks: true).font(.system(size: 14, weight: .semibold))
      .foregroundStyle(emphasis == .plain ? paint.ink : emphasis.ink(paint.palette)).frame(maxWidth: 64, alignment: .trailing)
  }
}

@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveExpandedTrailing: View {
  let paint: LivePaint
  let now: Date

  var body: some View {
    LiveFigure(figure: paint.look.figure, now: now)
      .font(paint.look.figureIsLarge ? .system(size: 28, weight: .semibold) : .system(size: 17, weight: .semibold))
      .foregroundStyle(paint.look.figureEmphasis.ink(paint.palette)).padding(.trailing, 4)
  }
}

@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveExpandedBottom: View {
  let paint: LivePaint
  let now: Date

  var body: some View {
    let look = paint.look
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        if look.footEnd != nil {
          LiveNameLine(paint: paint, title: .headline, subtitle: .subheadline)
          Spacer(minLength: 0)
          Text(look.footEnd ?? "").font(.subheadline.weight(.semibold)).foregroundStyle(paint.ink).lineLimit(1).layoutPriority(2)
        } else {
          Text(look.title).font(.headline).foregroundStyle(paint.palette.foreground.swiftUI).lineLimit(1).layoutPriority(1)
          Spacer(minLength: 0)
          Text(look.subtitle ?? "").font(.subheadline).foregroundStyle(paint.palette.foregroundMuted.swiftUI).lineLimit(1)
        }
      }
      LiveBar(paint: paint, now: now)
    }
    .padding(.horizontal, 4).dynamicTypeSize(...DynamicTypeSize.xLarge)
  }
}

// MARK: Watch and CarPlay

/// The small family: iOS sends it to the Watch's Smart Stack and to CarPlay.
@available(iOS 16.2, macOS 13.0, watchOS 9.0, *)
struct LiveSmallCard: View {
  let paint: LivePaint
  let now: Date

  var body: some View {
    let look = paint.look
    VStack(alignment: .leading, spacing: 1) {
      HStack(spacing: 6) {
        CatalogIconView(key: look.icon, side: 16).foregroundStyle(paint.ink)
        Text(look.shortTitle).font(.system(size: 15, weight: .semibold)).foregroundStyle(paint.palette.foreground.swiftUI).lineLimit(1)
        Spacer(minLength: 0)
        if look.bar != .none, let end = look.endTime {
          Text(end).font(.system(size: 13, weight: .medium)).foregroundStyle(paint.palette.foregroundMuted.swiftUI).lineLimit(1)
            .layoutPriority(1)
        }
      }
      if look.figure != .text("") {
        LiveFigure(figure: look.figure, now: now, alignment: .leading)
          .font(.system(size: look.figureIsLarge ? 24 : 17, weight: .semibold)).foregroundStyle(look.figureEmphasis.ink(paint.palette))
      }
      if look.bar != .none {
        LiveBar(paint: paint, now: now, height: 4).padding(.top, 2)
      } else if let line = look.caption ?? look.subtitle {
        Text(line).font(.system(size: 13)).foregroundStyle(paint.palette.foregroundMuted.swiftUI).lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, 11).padding(.vertical, 7)
  }
}
