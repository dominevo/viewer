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

/// A content of one paged list whose rows are `names`, three lines at most.
private func oneList(_ names: [String], limit: Int, divided: Bool = true) -> Any {
  let item: [String: Any] = ["kind": "text", "bind": "$.name", "size": "m", "lines": 3]
  let list: [String: Any] = [
    "kind": "list", "of": "a.rows", "limit": limit, "space": "m", "divided": divided, "paged": true, "item": item,
    "overflow": ["kind": "text", "bind": "$.moreText"],
  ]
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
    NotificationContentView(area: NotificationContentFitter.area(of: draw, width: Double(width), typeSize: type), pages: pages)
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

  @Test("the pager is whole at every text size", arguments: ["paged-vectors", "paged-two-lists", "both", "uncounted"])
  func thePagerIsNeverCut(name: String) throws {
    let tree = try draw(document(name))
    for type in DynamicTypeSize.allCases {
      let area = NotificationContentFitter.area(of: tree, width: Double(width), typeSize: type)
      #expect(area.draw == tree && !area.fit.clipped, "\(name) at \(type): \(area.fit)")
    }
  }

  @Test("pages too tall for the cap are drawn without a pager", arguments: [(16, 1), (10, 2)])
  func tooTallAPageHasNoPager(limit: Int, lines: Int) throws {
    let name = lines == 1 ? "Sensore" : String(repeating: "Un nome lungo che va a capo ", count: 2)
    let tree = try draw(oneList(Array(repeating: name, count: limit * 2), limit: limit))
    try #require(tree.hasPager)
    let area = NotificationContentFitter.area(of: tree, width: Double(width), typeSize: .large)
    #expect(!area.draw.hasPager)
    #expect(area.fit.points <= NotificationContentLimits.maxHeight)
    #expect(try CGFloat(picture(Area(draw: tree, pages: NotificationPages())).height) / 2 == 28 + CGFloat(area.fit.points), "the view draws that area")
  }

  /// The colour changes down a column of the card that only the lines cross: right of the names and of the range, left of
  /// the arrow.
  private func lines(_ image: CGImage) throws -> Int {
    let strip = try bytes(image, CGRect(x: 280, y: 14 + 12, width: 0.5, height: CGFloat(image.height) / 2 - 2 * (14 + 12)))
    let reds = stride(from: 0, to: strip.count, by: 4).map { Int(strip[$0]) }
    let ground = reds[0]
    return zip([ground] + reds, reds).filter { abs($0 - ground) <= 4 && abs($1 - ground) > 4 }.count
  }

  @Test("a divided page has a line between its rows and one over the pager, an undivided one has none")
  func aPageHasItsLines() throws {
    let names = (1...7).map { "R\($0)" }
    let tree = try draw(oneList(names, limit: 3))
    let list = try #require(lists(tree).first)
    let pages = NotificationPages()
    #expect(try lines(picture(Area(draw: tree, pages: pages))) == 3)
    pages.turn(list, by: 2)
    #expect(try lines(picture(Area(draw: tree, pages: pages))) == 1, "one row: only the line over the pager")
    #expect(try lines(picture(Area(draw: draw(oneList(names, limit: 3, divided: false)), pages: NotificationPages()))) == 0)
  }

  /// `view` in a window nobody sees, so that it takes events and has an accessibility tree.
  private func window(_ view: some View) -> KeyWindow {
    NSApplication.shared.setActivationPolicy(.prohibited)
    let host = NSHostingView(rootView: view)
    host.frame = CGRect(origin: .zero, size: host.fittingSize)
    let window = KeyWindow(contentRect: host.frame, styleMask: .borderless, backing: .buffered, defer: false)
    window.contentView = host
    window.alphaValue = 0
    window.orderBack(nil)
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    return window
  }

  /// Every text a screen reader finds under `element`.
  private func spoken(_ element: Any) -> [String] {
    // SwiftUI's nodes answer the accessibility selectors without declaring the protocol.
    guard let element = element as? NSObject else { return [] }
    func read(_ name: String) -> Any? { element.responds(to: NSSelectorFromString(name)) ? element.value(forKey: name) : nil }
    let own = [read("accessibilityLabel"), read("accessibilityValue")].compactMap { $0 as? String }
    return own + (read("accessibilityChildren") as? [Any] ?? []).flatMap(spoken)
  }

  @Test("a screen reader finds the rows of the current page only")
  func onlyTheCurrentPageIsSpoken() throws {
    let names = ["alfa", "beta", "gamma", "delta", "epsilon"]
    let tree = try draw(oneList(names, limit: 2))
    let list = try #require(lists(tree).first)
    let pages = NotificationPages()
    let window = window(Area(draw: tree, pages: pages))
    defer { window.orderOut(nil) }
    let host = try #require(window.contentView)
    // SwiftUI builds the tree only once a screen reader is there; this is how AppKit is told of one.
    NSApplication.shared.accessibilitySetValue(true, forAttribute: NSAccessibility.Attribute(rawValue: "AXEnhancedUserInterface"))
    RunLoop.main.run(until: Date().addingTimeInterval(0.2))
    func rows() -> [String] { spoken(host).filter(names.contains) }
    #expect(rows() == ["alfa", "beta"])
    pages.turn(list, by: 1)
    RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    #expect(rows() == ["gamma", "delta"])
  }

  @Test("the same content drawn by a new view stays on its page, until the pages are forgotten")
  func aNewViewKeepsThePage() throws {
    let pages = NotificationPages()
    let list = try #require(lists(draw(document("paged-two-lists"))).first)
    let first = try picture(Area(draw: draw(document("paged-two-lists")), pages: pages))
    pages.turn(list, by: 1)
    let whole = CGRect(x: 0, y: 0, width: CGFloat(first.width) / 2, height: CGFloat(first.height) / 2)
    let turned = try bytes(picture(Area(draw: draw(document("paged-two-lists")), pages: pages)), whole)
    #expect(try !same(turned, bytes(first, whole)))
    #expect(try same(turned, bytes(picture(Area(draw: draw(document("paged-two-lists")), pages: pages)), whole)))
    pages.reset()
    #expect(try same(bytes(picture(Area(draw: draw(document("paged-two-lists")), pages: pages)), whole), bytes(first, whole)))
  }

  @Test("a section without a list is its heading and its count, whatever text the count is")
  func aSectionWithoutAList() throws {
    func texts(_ draw: WidgetDraw) -> [String] {
      switch draw {
      case .text(let text, _, _, _, _, _, _): return [text]
      case .slot(_, let child): return texts(child)
      case .stack(_, _, _, _, let children): return children.flatMap(texts)
      default: return []
      }
    }
    let tree = try draw(document("uncounted"))
    #expect(lists(tree).map(\.pages.count) == [3])
    #expect(texts(tree) == ["Saltati", "15+", "Attivi", "240"])
  }

  @Test("a tap on an arrow turns its own list, and a dimmed one does nothing")
  func aTapTurnsThePage() throws {
    let tree = try draw(document("both"))
    let (first, second) = (try #require(lists(tree).first), try #require(lists(tree).last))
    let pages = NotificationPages()
    let window = window(Area(draw: tree, pages: pages))
    defer { window.orderOut(nil) }
    try tap(window, trailing: false)
    #expect(pages.book == ListPageBook(), "back is disabled on the first page")
    try tap(window, trailing: true)
    #expect(pages.book.page(of: second.key, in: second.pages) == 1)
    #expect(pages.book.page(of: first.key, in: first.pages) == 0, "the other list stays")
    try tap(window, trailing: false)
    #expect(pages.book.page(of: second.key, in: second.pages) == 0)
  }

  @Test("an arrow answers over its whole 44 by 44 points, not only on the face it paints")
  func theTouchAreaIsWhole() throws {
    #expect(PagerMetrics.touch >= 44)
    // One row a page: the fewer the texts, the less their rounding moves the pager from the foot of the card.
    let tree = try draw(oneList(["uno", "due"], limit: 1))
    let list = try #require(lists(tree).first)
    let pages = NotificationPages()
    let window = window(Area(draw: tree, pages: pages))
    defer { window.orderOut(nil) }
    // Two points inside each corner; the face is only 36 high, so it ends 18 from the centre.
    for (x, y) in [(-20, -20), (20, -20), (-20, 20), (20, 20)] {
      pages.reset()
      // The arrow was disabled on the last page: it answers again once the view is redrawn.
      RunLoop.main.run(until: Date().addingTimeInterval(0.1))
      try tap(window, trailing: true, CGSize(width: x, height: y))
      #expect(pages.book.page(of: list.key, in: list.pages) == 1, "a tap \(x), \(y) from the centre")
    }
  }

  /// A click on an arrow of the last pager; `offset` is from the centre of its touch area.
  private func tap(_ window: NSWindow, trailing: Bool, _ offset: CGSize = .zero) throws {
    // Counted from the bottom (AppKit's origin): margin, card padding, half an arrow.
    let point = CGPoint(x: (trailing ? 14 + width - 12 - 22 : 14 + 12 + 22) + offset.width, y: 14 + 12 + 22 + offset.height)
    for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
      let event = try #require(
        NSEvent.mouseEvent(
          with: kind, location: point, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
          windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
      window.sendEvent(event)
      RunLoop.main.run(until: Date().addingTimeInterval(0.05))
    }
  }

  /// `both`: the two-list message with nine rows in each list; `uncounted`: a count that is not a number over the first
  /// list, and a second section too long to be sent, which is its heading and count alone; `paged-vectors`: the hub's.
  private func document(_ name: String) throws -> Any {
    if name == "paged-vectors" { return try #require((fixture(name) as? [String: Any])?["content"]) }
    guard name != "paged-two-lists" else { return try fixture(name) }
    var document = try #require(fixture("paged-two-lists") as? [String: Any])
    var data = try #require(document["data"] as? [String: Any])
    var collections = try #require(data["collections"] as? [String: Any])
    collections["skipped.items"] = collections["active.items"]
    var records = try #require(data["records"] as? [String: [String: Any]])
    records["skipped"]?["count"] = ["t": "text", "v": name == "uncounted" ? "15+" : "9"]
    if name == "uncounted" {
      let rows = try #require(collections.removeValue(forKey: "active.items") as? [Any])
      collections["skipped.items"] = Array((rows + rows).prefix(15))
      records["active"]?["count"] = ["t": "text", "v": "240"]
      var tree = try #require(document["tree"] as? [String: Any])
      var sections = try #require(tree["children"] as? [[String: Any]])
      var first = try #require(sections[0]["children"] as? [[String: Any]])
      // The only list of a message has pages of six rows.
      first[1]["limit"] = 6
      sections[0]["children"] = first
      sections[1]["children"] = [try #require((sections[1]["children"] as? [Any])?.first)]
      tree["children"] = sections
      document["tree"] = tree
    }
    data["records"] = records
    data["collections"] = collections
    document["data"] = data
    return document
  }

  @Test("the pages render to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  func renderPages() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for name in ["paged-two-lists", "both", "uncounted", "paged-vectors"] {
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
