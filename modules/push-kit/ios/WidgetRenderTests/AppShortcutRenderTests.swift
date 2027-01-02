import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The app shortcut widgets drawn with the real SwiftUI host (planning#1824), on a current phone and the smallest one, light
// and dark: an app of each tone, an app without a tone, a long name, an app with a picture, a gone app, nothing picked,
// and the row of four with every kind of place. Invented apps. The PNGs are written only when `WIDGET_RENDER_OUT` names a
// directory; what each place says is checked always.

@Suite("App shortcut render")
struct AppShortcutRenderTests {
  private static let languages = AppShortcutApp(id: "language-practice", label: "Lingue", icon: "book", tone: .success)
  private static let media = AppShortcutApp(id: "media", label: "Media", icon: "film", tone: .heat)
  private static let calendar = AppShortcutApp(id: "calendar", label: "Calendario", icon: "calendar", tone: .danger)
  private static let cameras = AppShortcutApp(id: "viewer", label: "Telecamere", icon: "video", tone: .info)
  private static let long = AppShortcutApp(id: "long", label: "Amministrazione del sistema", icon: nil, tone: nil)

  @Test("a place says the app's name and Open, a gone app says so, an empty one asks to choose")
  func words() {
    #expect(AppShortcutWords.text("open", languages: ["it"]) == "Apri")
    #expect(AppShortcutWords.text("gone", languages: ["it"]) == "Non più disponibile")
    #expect(AppShortcutWords.text("goneHint", languages: ["it"]) == "Tieni premuto per cambiarla")
    #expect(AppShortcutWords.text("goneHint", languages: ["en"]) == "Touch and hold to change it")
    #expect(AppShortcutWords.text("choose", languages: ["en"]) == "Choose an app")
    #expect(AppShortcutWords.text("mine", languages: ["it"]) == "Le mie app")
    // Every glyph the faces draw by themselves is one the generated catalog has.
    for key in ["plus", "star", AppShortcutFace.fallbackIcon] { #expect(CatalogIcons.paths[key] != nil) }
  }

  @Test("the shortcut widgets render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let picture = try Self.picture()
    let small: [(String, AppShortcutPlace, PaletteRole?)] = [
      ("app", AppShortcutPlace(face: .app(Self.languages)), nil), ("app-media", AppShortcutPlace(face: .app(Self.media)), nil),
      ("app-tinted", AppShortcutPlace(face: .app(Self.cameras)), .info), ("long", AppShortcutPlace(face: .app(Self.long)), nil),
      ("picture", AppShortcutPlace(face: .app(Self.calendar), picture: picture), nil),
      ("gone", AppShortcutPlace(face: .gone(label: "Lingue")), nil), ("choose", AppShortcutPlace(face: .choose), nil),
    ]
    let rows: [(String, [AppShortcutPlace])] = [
      ("four", [Self.languages, Self.media, Self.calendar, Self.cameras].map { AppShortcutPlace(face: .app($0)) }),
      ("mixed", [AppShortcutPlace(face: .app(Self.long)), AppShortcutPlace(face: .gone(label: "Media")), AppShortcutPlace(face: .app(Self.calendar), picture: picture), AppShortcutPlace(face: .choose)]),
      ("empty", Array(repeating: AppShortcutPlace(face: .choose), count: 4)),
    ]
    for scheme in [ColorScheme.light, .dark] {
      let tag = scheme == .dark ? "dark" : "light"
      for language in ["it", "en"] {
        for (size, label, points) in HomeFrame<EmptyView, Color>.sizes where size == .small {
          for (name, place, tint) in small {
            try writePNG(
              HomeFrame(
                size: points, scheme: scheme, backdrop: AppShortcutBackdrop.view(scheme: scheme, tone: tint, accessory: false),
                content: AppShortcutSmallView(place: place, languages: [language])),
              to: directory.appendingPathComponent("shortcut-\(name)-\(label)-\(language)-\(tag).png"))
          }
        }
        for (size, label, points) in HomeFrame<EmptyView, Color>.sizes where size == .medium {
          for (name, places) in rows {
            try writePNG(
              HomeFrame(
                size: points, scheme: scheme, backdrop: AppShortcutBackdrop.view(scheme: scheme, tone: nil, accessory: false),
                // No address: the harness cannot draw a `Link`, which is the widget's own tap and changes no pixel.
                content: AppShortcutsMediumView(places: places, languages: [language]) { _ in nil }),
              to: directory.appendingPathComponent("shortcuts-\(name)-\(label)-\(language)-\(tag).png"))
          }
        }
      }
      for (name, face) in [("app", AppShortcutFace.app(Self.languages)), ("gone", .gone(label: "Lingue")), ("choose", .choose)] {
        try writePNG(
          AppShortcutCircularView(place: AppShortcutPlace(face: face), languages: ["it"]).foregroundStyle(.white).frame(width: 72, height: 72)
            .background(Color(white: 0.35)).clipShape(Circle()).padding(8).background(Color(white: 0.2)).environment(\.colorScheme, scheme),
          to: directory.appendingPathComponent("shortcut-circular-\(name)-\(tag).png"))
      }
    }
  }

  /// A picture an addon could ship: a plain square drawn here, as PNG.
  @MainActor private static func picture() throws -> Data {
    let renderer = ImageRenderer(content: Color(white: 0.5).frame(width: 64, height: 64).overlay(Circle().fill(Color.white).padding(14)))
    guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else {
      throw RenderError.noImage("picture")
    }
    return png
  }
}
