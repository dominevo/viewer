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
  var inset: Double = 0

  var body: some View {
    NotificationContentView(
      area: NotificationContentFitter.area(of: draw, width: Double(notificationWidth), typeSize: type, inset: inset),
      pages: NotificationPages())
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

/// How many pixels of `hex` (within 3 per channel) the picture holds: a row's colour dot is drawn whole or it is not.
private func pixels(of hex: String, in image: CGImage) -> Int {
  let width = image.width
  let height = image.height
  var data = [UInt8](repeating: 0, count: width * height * 4)
  guard
    let context = CGContext(
      data: &data, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
  else { return 0 }
  context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
  let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
  let want = [Int((value >> 16) & 255), Int((value >> 8) & 255), Int(value & 255)]
  var count = 0
  for offset in stride(from: 0, to: data.count, by: 4)
  where (0..<3).allSatisfy({ abs(Int(data[offset + $0]) - want[$0]) <= 3 }) { count += 1 }
  return count
}

private let sixDots = ["#4ade80", "#60a5fa", "#c084fc", "#fb923c", "#f43f5e", "#facc15"]

@Suite("Notification content render")
struct WidgetRenderContentTests {

  // MARK: the host's inset (planning#1818)

  private static func decoded(_ tree: String, ask: Bool = false) throws -> NotificationContent {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    var document = try #require(
      try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("Tests/Fixtures/content/ask-word.json"))) as? [String: Any])
    document["tree"] = try JSONSerialization.jsonObject(with: Data(tree.utf8))
    if !ask { document["ask"] = nil }
    return try NotificationContentWire.decode(JSONSerialization.data(withJSONObject: document)).get()
  }

  @Test(
    "an empty tree beside a question draws nothing: no card, no inset, at any text size",
    arguments: [DynamicTypeSize.large, .xxxLarge, .accessibility2, .accessibility5])
  @MainActor
  func emptyTreeTakesNoRoom(type: DynamicTypeSize) throws {
    let empty = try Self.decoded(#"{"kind":"column","children":[]}"#, ask: true)
    #expect(empty.ask != nil)
    #expect(empty.cardInset == NotificationContent.hostInset, "a bare tree: the inset would apply if it drew anything")
    for width in [320.0, 358.0, 402.0] {
      let area = NotificationContentFitter.area(of: empty.draw(), width: width, typeSize: type, inset: empty.cardInset)
      #expect(area.fit.points == 0, "the view controller hides a part with no height")
      #expect(!area.fit.clipped)
    }
  }

  @Test("a bare tree stands the question's inset from every edge of its card", arguments: [DynamicTypeSize.large, .accessibility2])
  @MainActor
  func bareTreeIsInset(type: DynamicTypeSize) throws {
    let bare = try Self.decoded(#"{"kind":"column","children":[{"kind":"text","text":"12 words to review"},{"kind":"text","text":"German"}]}"#)
    #expect(bare.cardInset == 14)
    let flush = NotificationContentFitter.area(of: bare.draw(), width: Double(notificationWidth), typeSize: type)
    let inset = NotificationContentFitter.area(of: bare.draw(), width: Double(notificationWidth), typeSize: type, inset: bare.cardInset)
    #expect(flush.fit.points > 0)
    #expect(abs(inset.fit.points - (flush.fit.points + 28 * inset.fit.scale)) < 0.5, "two short lines: only the inset is added, above and below")
    let drawn = height(Notification(draw: bare.draw(), scheme: .dark, type: type, inset: bare.cardInset))
    #expect(abs(drawn - height(Notification(draw: bare.draw(), scheme: .dark, type: type)) - 28 * inset.fit.scale) <= 1, "the view draws what was measured")
  }

  @Test("a tree that pads itself is drawn exactly as before")
  @MainActor
  func paddedTreeIsUntouched() throws {
    for name in fixtures {
      let padded = try content(name)
      #expect(padded.cardInset == 0)
      let area = NotificationContentFitter.area(of: padded.draw(), width: Double(notificationWidth), typeSize: .large, inset: padded.cardInset)
      #expect(area == NotificationContentFitter.area(of: padded.draw(), width: Double(notificationWidth), typeSize: .large))
    }
  }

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

  @Test("a short event keeps the user's full large text scale")
  @MainActor
  func aShortEventKeepsTheFullScale() throws {
    let draw = try content("calendar-timed").draw(locale: Locale(identifier: "en_US"), languages: ["en"])
    let normal = height(Notification(draw: draw, scheme: .light))
    let large = height(Notification(draw: draw, scheme: .light, type: .accessibility3))
    let fit = NotificationContentFitter.area(of: draw, width: Double(notificationWidth), typeSize: .accessibility3).fit
    #expect(fit.scale == NotificationContentLimits.textScale(NotificationContentFitter.factor(.accessibility3)), "not lowered")
    #expect(!fit.clipped)
    #expect(large > normal * 1.2, "the zoom follows the text size: \(normal) -> \(large)")
    #expect(abs(large - 28 - CGFloat(fit.points)) < 1, "the area is exactly what the fit says")
  }

  @Test("a long digest lowers the scale to fit the cap instead of losing rows")
  @MainActor
  func aLongDigestLowersTheScale() throws {
    let draw = try content("calendar-digest-six").draw(locale: Locale(identifier: "en_US"), languages: ["en"])
    let full = NotificationContentLimits.textScale(NotificationContentFitter.factor(.accessibility5))
    let fit = NotificationContentFitter.area(of: draw, width: Double(notificationWidth), typeSize: .accessibility5).fit
    #expect(fit.scale < full, "lowered from \(full) to \(fit.scale)")
    #expect(fit.scale >= 1)
    #expect(!fit.clipped)
    #expect(fit.points <= NotificationContentLimits.maxHeight)
    let asked = NotificationContentFitter.area(of: draw, width: Double(notificationWidth), typeSize: .large).fit
    #expect(asked.scale == 1 && !asked.clipped, "the default size is never lowered")
  }

  /// The area is cut at the cap only when the content does not fit even at the floor scale: the six-row digest at the
  /// largest sizes shrinks instead of losing rows, so every row's dot is whole (the same pixel count as the first).
  @Test("a six-row digest keeps all its rows at every text size", arguments: [DynamicTypeSize.large, .accessibility3, .accessibility5])
  @MainActor
  func sixRowsAreNeverCut(type: DynamicTypeSize) throws {
    let draw = try content("calendar-digest-six").draw(locale: Locale(identifier: "en_US"), languages: ["en"])
    let renderer = ImageRenderer(content: Notification(draw: draw, scheme: .dark, type: type))
    renderer.scale = 2
    let image = try #require(renderer.cgImage)
    #expect(CGFloat(image.height) / 2 - 28 <= NotificationContentLimits.maxHeight + 0.5)
    let counts = sixDots.map { pixels(of: $0, in: image) }
    let first = try #require(counts.first)
    #expect(first > 20, "the dots are drawn: \(counts)")
    for (index, count) in counts.enumerated() {
      #expect(abs(count - first) * 20 <= first, "row \(index + 1) is whole at \(type): \(counts)")
    }
  }

  @Test("the six-row digest renders to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderSixRows() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let draw = try content("calendar-digest-six").draw(locale: Locale(identifier: "en_US"), languages: ["en"])
    for (word, type) in [("default", DynamicTypeSize.large), ("accessibility3", .accessibility3), ("accessibility5", .accessibility5)] {
      try writePNG(Notification(draw: draw, scheme: .dark, type: type), to: directory.appendingPathComponent("six-\(word)-dark.png"))
    }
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
