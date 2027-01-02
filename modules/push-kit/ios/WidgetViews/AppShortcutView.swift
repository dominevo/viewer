import SwiftUI
import WidgetKit

#if canImport(PushKitCore)
  import PushKitCore
#endif

// The app shortcut widgets (planning#1824): one app of a server as a tile with its name (small), four of them in a row
// (medium), and the bare glyph on the Lock Screen. What a place shows is an `AppShortcutFace` (Core); nothing here reads
// the hub. Colours are the generated palette's: a tone is one of its filled roles, no tone is the neutral pair.

/// One place of the widget: what it shows, and the picture of an app whose icon is an image (nil: the glyph).
struct AppShortcutPlace {
  let face: AppShortcutFace
  let picture: Data?

  init(face: AppShortcutFace, picture: Data? = nil) {
    self.face = face
    self.picture = picture
  }
}

enum AppShortcutWords {
  static func text(_ key: String, languages: [String]) -> String { NativeText.text("widget.shortcut.\(key)", [:], preferredLanguages: languages) }
}

/// The diagonal stroke of an app that is gone.
private struct GoneMark: Shape {
  func path(in rect: CGRect) -> Path {
    var path = Path()
    path.move(to: CGPoint(x: rect.minX + rect.width * 0.32, y: rect.minY + rect.height * 0.32))
    path.addLine(to: CGPoint(x: rect.maxX - rect.width * 0.32, y: rect.maxY - rect.height * 0.32))
    return path
  }
}

/// The tile of one place: the app's glyph on its tone, its picture, the stroke of a gone app or the dashed plus.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct AppShortcutTile: View {
  let place: AppShortcutPlace
  let side: CGFloat
  let palette: Palette

  private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: side * 0.26, style: .continuous) }

  var body: some View {
    switch place.face {
    case .choose:
      shape.strokeBorder(palette.foregroundSubtle.swiftUI, style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
        .overlay(CatalogIconView(key: "plus", side: side * 0.46).foregroundStyle(palette.foregroundMuted.swiftUI))
        .frame(width: side, height: side)
    case .gone:
      shape.fill(palette.surfaceHover.swiftUI)
        .overlay(GoneMark().stroke(palette.foregroundSubtle.swiftUI, style: StrokeStyle(lineWidth: side / 24, lineCap: .round)))
        .frame(width: side, height: side)
    case .app(let app):
      if let image = Self.image(place.picture) {
        // As the shell's own tile wears it: the neutral tile, the icon inside at the same share of it.
        shape.fill(palette.surfaceHover.swiftUI)
          .overlay(image.resizable().scaledToFit().frame(width: side * Self.pictureShare, height: side * Self.pictureShare))
          .frame(width: side, height: side)
      } else {
        let pair = app.tone.map { $0.role.fillPair(in: palette) } ?? (palette.neutralFill, palette.neutralOn)
        shape.fill(pair.0.swiftUI)
          .overlay(CatalogIconView(key: place.face.icon ?? AppShortcutFace.fallbackIcon, side: side * 0.48).foregroundStyle(pair.1.swiftUI))
          .frame(width: side, height: side)
      }
    }
  }

  /// The shell's tile draws an image icon at 24 of its 34 points (`ShellAppTile`).
  static let pictureShare: CGFloat = 24 / 34

  static func image(_ data: Data?) -> Image? {
    guard let data else { return nil }
    #if canImport(UIKit)
      return UIImage(data: data).map(Image.init(uiImage:))
    #elseif canImport(AppKit)
      return NSImage(data: data).map(Image.init(nsImage:))
    #else
      return nil
    #endif
  }
}

/// The small widget: the tile on top, the app's name and one line under it.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct AppShortcutSmallView: View {
  let place: AppShortcutPlace
  var languages: [String] = Locale.preferredLanguages
  @Environment(\.colorScheme) private var colorScheme

  private var palette: Palette { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }
  private func word(_ key: String) -> String { AppShortcutWords.text(key, languages: languages) }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      AppShortcutTile(place: place, side: 56, palette: palette)
      Spacer(minLength: 6)
      lines
    }
    .padding(15)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .overlay {
      if case .choose = place.face {
        RoundedRectangle(cornerRadius: 20, style: .continuous)
          .strokeBorder(palette.foregroundSubtle.swiftUI, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5])).padding(3)
      }
    }
    .accessibilityElement(children: .combine)
  }

  @ViewBuilder private var lines: some View {
    switch place.face {
    case .choose:
      title(word("choose"), palette.foreground)
      note(word("chooseHint"), palette.foregroundMuted, lines: 2)
    case .app(let app):
      title(app.label, palette.foreground)
      note(word("open"), palette.foregroundMuted, lines: 1)
    case .gone(let label):
      title(label, palette.foregroundMuted)
      note(word("gone"), palette.danger, lines: 1)
      note(word("goneHint"), palette.foregroundMuted, lines: 2)
    }
  }

  private func title(_ text: String, _ colour: PaletteColor) -> some View {
    Text(text).font(.system(size: 17, weight: .bold)).foregroundStyle(colour.swiftUI).lineLimit(1).minimumScaleFactor(0.7)
  }

  private func note(_ text: String, _ colour: PaletteColor, lines: Int) -> some View {
    Text(text).font(.system(size: 12)).foregroundStyle(colour.swiftUI).lineLimit(lines).minimumScaleFactor(0.8)
      .fixedSize(horizontal: false, vertical: true)
  }
}

/// The medium widget: up to four places in a row, each with its own tap (`destination`).
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct AppShortcutsMediumView: View {
  static let places = 4

  let places: [AppShortcutPlace]
  var languages: [String] = Locale.preferredLanguages
  let destination: (AppShortcutFace) -> URL?
  @Environment(\.colorScheme) private var colorScheme

  private var palette: Palette { (colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette }
  private func word(_ key: String) -> String { AppShortcutWords.text(key, languages: languages) }
  private var nothingPicked: Bool { places.allSatisfy { $0.face == .choose } }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 6) {
        CatalogIconView(key: "star", side: 13).foregroundStyle(palette.foregroundMuted.swiftUI)
        Text(word("mine")).font(.system(size: 13, weight: .semibold)).foregroundStyle(palette.foreground.swiftUI).lineLimit(1)
      }
      if nothingPicked {
        Text(word("chooseHint")).font(.system(size: 12)).foregroundStyle(palette.foregroundMuted.swiftUI).lineLimit(1)
          .minimumScaleFactor(0.8).padding(.top, 2)
      }
      Spacer(minLength: 6)
      HStack(alignment: .top, spacing: 0) {
        ForEach(Array(places.prefix(Self.places).enumerated()), id: \.offset) { _, place in
          cell(place).frame(maxWidth: .infinity)
        }
      }
    }
    .padding(.horizontal, 12).padding(.vertical, 15)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }

  @ViewBuilder private func cell(_ place: AppShortcutPlace) -> some View {
    let column = VStack(spacing: 6) {
      AppShortcutTile(place: place, side: 52, palette: palette)
      Text(label(place.face)).font(.system(size: 12, weight: .semibold))
        .foregroundStyle((isGone(place.face) ? palette.foregroundMuted : palette.foreground).swiftUI)
        .lineLimit(1).padding(.horizontal, 3)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(isGone(place.face) ? "\(label(place.face)), \(word("gone"))" : place.face == .choose ? word("choose") : label(place.face))
    if let url = destination(place.face) { Link(destination: url) { column } } else { column }
  }

  private func isGone(_ face: AppShortcutFace) -> Bool {
    if case .gone = face { return true }
    return false
  }

  /// A gone app keeps its name, dimmed under its struck tile; an empty place has none.
  private func label(_ face: AppShortcutFace) -> String {
    switch face {
    case .choose: return " "
    case .app(let app): return app.label
    case .gone(let label): return label
    }
  }
}

/// The Lock Screen circle: the app's picture or glyph alone, in the one colour the system paints it.
@available(iOS 16.0, macOS 13.0, watchOS 9.0, *)
struct AppShortcutCircularView: View {
  let place: AppShortcutPlace
  var languages: [String] = Locale.preferredLanguages

  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      switch face {
      case .choose: CatalogIconView(key: "plus", side: 24)
      case .app:
        if let image = AppShortcutTile.image(place.picture) {
          image.resizable().scaledToFit().frame(width: 32, height: 32)
        } else {
          CatalogIconView(key: face.icon ?? AppShortcutFace.fallbackIcon, side: 24)
        }
      case .gone: GoneMark().stroke(style: StrokeStyle(lineWidth: 2, lineCap: .round)).frame(width: 40, height: 40).opacity(0.6)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(spoken)
  }

  private var face: AppShortcutFace { place.face }

  private var spoken: String {
    switch face {
    case .choose: return AppShortcutWords.text("choose", languages: languages)
    case .app(let app): return app.label
    case .gone(let label): return "\(label), \(AppShortcutWords.text("gone", languages: languages))"
    }
  }
}

/// The widget's background: the surface, or an app's tone mixed over it as the Devices widgets tint theirs.
enum AppShortcutBackdrop {
  @ViewBuilder static func view(scheme: ColorScheme, tone: PaletteRole?, accessory: Bool) -> some View {
    let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
    if accessory {
      Color.clear
    } else if let tone {
      tone.color(in: palette).mixed(over: palette.surface, amount: WidgetBackdrop.litFill).swiftUI
    } else {
      palette.surface.swiftUI
    }
  }
}
