import Foundation
import SwiftUI
import Testing

@testable import NotificationContentHost
@testable import PushKitCore
@testable import WidgetViews

// The content area of an expanded notification (planning#1502): the real view the content extension shows, drawn from
// the calendar fixtures. The PNGs (light, dark, large text) are written only when WIDGET_RENDER_OUT is set; the height
// checks always run.

private let fixtures = ["calendar-timed", "calendar-all-day", "calendar-digest"]
private let rightToLeftFixtures = ["calendar-timed-rtl", "calendar-digest-rtl"]
private let notificationWidth: CGFloat = 358

private func content(_ name: String) throws -> NotificationContent {
  // `#filePath` is `.../ios/WidgetRenderTests/<this file>`: the fixtures are the core suite's own.
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  let body = try Data(contentsOf: root.appendingPathComponent("Tests/Fixtures/content/\(name).json"))
  return try NotificationContentWire.decode(body).get()
}

/// What the extension puts on screen: the area at the notification's width over a card of the surface.
private struct Notification: View {
  let draw: WidgetDraw
  let scheme: ColorScheme
  var type: DynamicTypeSize = .large
  var direction: LayoutDirection = .leftToRight

  var body: some View {
    NotificationContentView(draw: draw)
      .padding(14)
      .frame(width: notificationWidth + 28)
      .background((scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.surface.swiftUI)
      .environment(\.colorScheme, scheme)
      .environment(\.dynamicTypeSize, type)
      .environment(\.layoutDirection, direction)
  }
}

@MainActor
private func height(_ view: some View) -> CGFloat {
  let renderer = ImageRenderer(content: view)
  renderer.scale = 1
  return CGFloat(renderer.cgImage?.height ?? 0)
}

@Suite("Notification content render")
struct WidgetRenderContentTests {
  @Test("every fixture has a height, and it never passes the cap")
  @MainActor
  func heightIsBoundedByTheCap() throws {
    for name in fixtures {
      let draw = try content(name).draw(locale: Locale(identifier: "en_US"), languages: ["en"])
      let normal = height(Notification(draw: draw, scheme: .dark)) - 28
      #expect(normal > 40, "\(name) has a body")
      #expect(normal <= NotificationContentLimits.maxHeight, "\(name) is within the cap")
    }
  }

  @Test("a larger text size makes the area taller, and the cap still holds")
  @MainActor
  func largeTextGrowsTheAreaUntilTheCap() throws {
    let draw = try content("calendar-timed").draw(locale: Locale(identifier: "en_US"), languages: ["en"])
    let normal = height(Notification(draw: draw, scheme: .light))
    let large = height(Notification(draw: draw, scheme: .light, type: .accessibility3))
    #expect(large > normal * 1.2, "the zoom follows the text size: \(normal) -> \(large)")
    #expect(large - 28 <= NotificationContentLimits.maxHeight)
  }

  @Test("the fixtures render to PNGs, light, dark and large text", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderFixtures() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for name in fixtures {
      let draw = try content(name).draw(locale: Locale(identifier: "en_US"), languages: ["en"])
      for scheme in [ColorScheme.dark, .light] {
        let word = scheme == .dark ? "dark" : "light"
        try writePNG(Notification(draw: draw, scheme: scheme), to: directory.appendingPathComponent("\(name)-\(word).png"))
      }
      try writePNG(
        Notification(draw: draw, scheme: .dark, type: .accessibility3), to: directory.appendingPathComponent("\(name)-dark-large.png"))
    }
  }

  @Test("right-to-left fixtures render, mirrored", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderRightToLeft() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    for name in rightToLeftFixtures {
      let draw = try content(name).draw(locale: Locale(identifier: "he_IL"), languages: ["he"])
      for scheme in [ColorScheme.dark, .light] {
        let word = scheme == .dark ? "dark" : "light"
        try writePNG(
          Notification(draw: draw, scheme: scheme, direction: .rightToLeft),
          to: directory.appendingPathComponent("\(name)-\(word).png"))
      }
    }
  }
}
