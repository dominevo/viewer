import AppKit
import Foundation
import SwiftUI
import Testing

@testable import NotificationContentHost
@testable import PushKitCore
@testable import WidgetViews

// A list that turns pages in the expanded notification (planning#1550), in the view the extension shows. The PNGs are
// written only when WIDGET_RENDER_OUT is set.

private let width: CGFloat = 358

private func fixture(_ name: String) throws -> Any {
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  return try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("Tests/Fixtures/content/\(name).json")))
}

private func draw(_ document: Any, language: String = "it") throws -> WidgetDraw {
  try NotificationContentWire.decode(JSONSerialization.data(withJSONObject: document)).get()
    .draw(locale: Locale(identifier: language), languages: [language])
}

private func lists(_ draw: WidgetDraw) -> [DrawPages] {
  switch draw {
  case .pages(let list): return [list]
  case .stack(_, _, _, _, let children): return children.flatMap(lists)
  default: return []
  }
}

/// A content of one paged list whose rows are `names` long, two lines at most.
private func oneList(_ names: [String], limit: Int, paged: Bool = true) -> Any {
  let item: [String: Any] = ["kind": "text", "bind": "$.name", "size": "m", "lines": 3]
  let list: [String: Any] = ["kind": "list", "of": "a.rows", "limit": limit, "space": "m", "divided": true, "paged": paged, "item": item]
  let rows = names.map { ["name": ["t": "text", "v": $0]] }
  return ["v": 1, "tree": ["kind": "column", "pad": "l", "children": [list]], "data": ["records": [:], "collections": ["a.rows": rows]]] as [String: Any]
}

private struct Area: View {
  let draw: WidgetDraw
  let pages: NotificationPages
  var scheme: ColorScheme = .dark
  var type: DynamicTypeSize = .large
  var direction: LayoutDirection = .leftToRight

  var body: some View {
    NotificationContentView(
      draw: draw, fit: NotificationContentFitter.fit(draw: draw, width: Double(width), typeSize: type), pages: pages)
      .padding(14)
      .frame(width: width + 28)
      .background((scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.surface.swiftUI)
      .environment(\.colorScheme, scheme)
      .environment(\.dynamicTypeSize, type)
      .environment(\.layoutDirection, direction)
  }
}

@MainActor
private func picture(_ view: some View) throws -> CGImage {
  let renderer = ImageRenderer(content: view)
  renderer.scale = 2
  return try #require(renderer.cgImage)
}

/// The RGBA bytes of `rect` (in points from the top left) of a picture drawn at 2x.
private func bytes(_ image: CGImage, _ rect: CGRect) throws -> [UInt8] {
  let cut = try #require(image.cropping(to: CGRect(x: rect.minX * 2, y: rect.minY * 2, width: rect.width * 2, height: rect.height * 2)))
  var data = [UInt8](repeating: 0, count: cut.width * cut.height * 4)
  let context = try #require(
    CGContext(
      data: &data, width: cut.width, height: cut.height, bitsPerComponent: 8, bytesPerRow: cut.width * 4,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
  context.draw(cut, in: CGRect(x: 0, y: 0, width: cut.width, height: cut.height))
  return data
}

/// The same picture: the renderer's antialiasing may move a channel by a few steps between two runs.
private func same(_ a: [UInt8], _ b: [UInt8]) -> Bool {
  a.count == b.count && !zip(a, b).contains { abs(Int($0) - Int($1)) > 12 }
}

/// A window that takes a click as the front one, without being shown.
private final class KeyWindow: NSWindow {
  override var isKeyWindow: Bool { true }
  override var isMainWindow: Bool { true }
  override var canBecomeKey: Bool { true }
}

@Suite("Notification paged list render")
@MainActor
struct WidgetRenderPagesTests {
  /// The bottom strip of the card, where the pager of a last list sits.
  private func arrow(_ image: CGImage, trailing: Bool) throws -> [UInt8] {
    let bottom = CGFloat(image.height) / 2 - 14 - 12 - 44
    return try bytes(image, CGRect(x: trailing ? 14 + width - 12 - 44 : 14 + 12, y: bottom, width: 44, height: 44))
  }

  @Test("turning a page changes the rows and the arrows, never the height")
  func thePageTurnsInPlace() throws {
    let tree = try draw(fixture("paged-two-lists"))
    let list = try #require(lists(tree).first)
    let pages = NotificationPages()
    var pictures: [CGImage] = []
    for _ in 0..<3 {
      pictures.append(try picture(Area(draw: tree, pages: pages)))
      pages.turn(list, by: 1)
    }
    #expect(Set(pictures.map(\.height)).count == 1, "\(pictures.map(\.height))")
    let back = try pictures.map { try arrow($0, trailing: false) }
    let forward = try pictures.map { try arrow($0, trailing: true) }
    #expect(!same(back[0], back[1]) && same(back[1], back[2]), "back is dimmed on the first page only")
    #expect(same(forward[0], forward[1]) && !same(forward[1], forward[2]), "forward is dimmed on the last page only")
    // The short list above does not move or change.
    let above = CGRect(x: 14, y: 14, width: width, height: 100)
    #expect(try same(bytes(pictures[0], above), bytes(pictures[2], above)))
  }

  @Test("the list is as tall as its fullest page, whichever page is shown", arguments: [DynamicTypeSize.large, .xxxLarge])
  func theFullestPageSetsTheHeight(type: DynamicTypeSize) throws {
    let long = String(repeating: "Un nome molto lungo che va a capo ", count: 3)
    let tree = try draw(oneList(["uno", "due", long, long, "tre"], limit: 2))
    let list = try #require(lists(tree).first)
    let pages = NotificationPages()
    let first = try picture(Area(draw: tree, pages: pages, type: type)).height
    pages.turn(list, by: 1)
    #expect(try picture(Area(draw: tree, pages: pages, type: type)).height == first, "the tall page")
    pages.turn(list, by: 1)
    #expect(try picture(Area(draw: tree, pages: pages, type: type)).height == first, "the short last page")
    let short = try draw(oneList(["uno", "due", "tre", "quattro", "cinque"], limit: 2))
    #expect(try picture(Area(draw: short, pages: NotificationPages(), type: type)).height < first, "the long names did count")
  }

  @Test("the pager is whole at every text size", arguments: ["paged-vectors", "paged-two-lists", "both"])
  func thePagerIsNeverCut(name: String) throws {
    let tree = try draw(document(name))
    for type in DynamicTypeSize.allCases {
      let fit = NotificationContentFitter.fit(draw: tree, width: Double(width), typeSize: type)
      #expect(!fit.clipped, "\(name) at \(type): \(fit)")
    }
  }

  @Test("the touch areas are at least 44 points")
  func touchAreas() { #expect(PagerMetrics.touch >= 44) }

  @Test("a tap on an arrow turns its own list, and a dimmed one does nothing")
  func aTapTurnsThePage() throws {
    let tree = try draw(document("both"))
    let (first, second) = (try #require(lists(tree).first), try #require(lists(tree).last))
    let pages = NotificationPages()
    NSApplication.shared.setActivationPolicy(.prohibited)
    let host = NSHostingView(rootView: Area(draw: tree, pages: pages))
    host.frame = CGRect(origin: .zero, size: host.fittingSize)
    let window = KeyWindow(contentRect: host.frame, styleMask: .borderless, backing: .buffered, defer: false)
    window.contentView = host
    window.alphaValue = 0
    window.orderBack(nil)
    defer { window.orderOut(nil) }
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    func tap(trailing: Bool) throws {
      // The last pager, counted from the bottom (AppKit's origin): margin, card padding, half an arrow.
      let point = CGPoint(x: trailing ? 14 + width - 12 - 22 : 14 + 12 + 22, y: 14 + 12 + 22)
      for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
        let event = try #require(
          NSEvent.mouseEvent(
            with: kind, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
        window.sendEvent(event)
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
      }
    }
    try tap(trailing: false)
    #expect(pages.book == ListPageBook(), "back is disabled on the first page")
    try tap(trailing: true)
    #expect(pages.book.page(of: second.key, in: second.pages) == 1)
    #expect(pages.book.page(of: first.key, in: first.pages) == 0, "the other list stays")
    try tap(trailing: false)
    #expect(pages.book.page(of: second.key, in: second.pages) == 0)
    pages.turn(second, by: 1)
    pages.reset()
    #expect(pages.book == ListPageBook(), "opened again, it starts at the first page")
  }

  /// `both`: the two-list message with nine rows in each list; `paged-vectors`: the hub's.
  private func document(_ name: String) throws -> Any {
    if name == "paged-vectors" { return try #require((fixture(name) as? [String: Any])?["content"]) }
    guard name == "both" else { return try fixture(name) }
    var document = try #require(fixture("paged-two-lists") as? [String: Any])
    var data = try #require(document["data"] as? [String: Any])
    var collections = try #require(data["collections"] as? [String: Any])
    collections["skipped.items"] = collections["active.items"]
    data["collections"] = collections
    document["data"] = data
    return document
  }

  @Test("the pages render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  func renderPages() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for name in ["paged-two-lists", "both", "paged-vectors"] {
      let tree = try draw(document(name))
      let list = try #require(lists(tree).last)
      for scheme in [ColorScheme.dark, .light] {
        let word = scheme == .dark ? "dark" : "light"
        let pages = NotificationPages()
        try writePNG(
          Area(draw: tree, pages: pages, scheme: scheme, type: .accessibility2), to: directory.appendingPathComponent("\(name)-large-\(word).png"))
        for page in 1...list.pages.count {
          try writePNG(Area(draw: tree, pages: pages, scheme: scheme), to: directory.appendingPathComponent("\(name)-page\(page)-\(word).png"))
          pages.turn(list, by: 1)
        }
      }
      try writePNG(
        Area(draw: tree, pages: NotificationPages(), direction: .rightToLeft), to: directory.appendingPathComponent("\(name)-rtl-dark.png"))
    }
  }
}
