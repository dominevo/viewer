import AppKit
import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchContentHost
@testable import WatchCore
@testable import WidgetViews

// The content area on the watch (planning#1550), in the view the long look and the notification's page show, at the widths
// of the smallest and the largest watch the kit runs on.

private let widths: [CGFloat] = [168, 197]

private func draw(_ name: String, rename: String? = nil) throws -> WidgetDraw {
  let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
  var text = try String(contentsOf: root.appendingPathComponent("Tests/Fixtures/content/\(name).json"), encoding: .utf8)
  if let rename { text = text.replacingOccurrences(of: "Finestra uno", with: rename) }
  return try NotificationContentWire.decode(Data(text.utf8)).get().draw(locale: Locale(identifier: "it"), languages: ["it"])
}

@MainActor
private func height(_ draw: WidgetDraw, pages: NotificationPages, width: CGFloat, type: DynamicTypeSize = .large) -> CGFloat {
  let view = WatchContentView(draw: draw, pages: pages).environment(\.dynamicTypeSize, type).environment(\.colorScheme, .dark)
  return NSHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
}

/// A row of a name and a word on the right, and what it would be with a name alone.
private func row(_ name: String, _ note: String) -> WidgetDraw {
  func text(_ value: String, _ size: WidgetSize) -> WidgetDraw { .text(value, size: size, weight: .regular, ink: .foreground, lines: 1, shrink: false) }
  let slot = DrawSlot(width: 0, grow: true, align: .start, size: .m)
  return .stack(axis: .row, space: .m, align: .center, box: DrawBox(), children: [.slot(slot, text(name, .m)), text(note, .s)])
}

private func firstPaged(_ draw: WidgetDraw) -> DrawPages? {
  switch draw {
  case .pages(let list): return list
  case .stack(_, _, _, _, let children): return children.lazy.compactMap(firstPaged).first
  default: return nil
  }
}

@MainActor
struct WidgetRenderWatchContentTests {
  @Test("a long name takes a second line instead of being cut to one", arguments: widths)
  func longName(width: CGFloat) throws {
    let short = height(try draw("alarm-refused"), pages: NotificationPages(), width: width)
    let long = height(try draw("alarm-refused", rename: "Contatto del secondo sensore"), pages: NotificationPages(), width: width)
    #expect(long > short + 8, "\(long) against \(short)")
    let endless = height(
      try draw("alarm-refused", rename: String(repeating: "Contatto del secondo sensore ", count: 6)), pages: NotificationPages(), width: width)
    #expect(endless == long, "two lines at most")
  }

  @Test("a row whose name and word fit on one line stays on one line")
  func wholeRow() {
    let one = height(row("Sensore", "aperta"), pages: NotificationPages(), width: 168)
    #expect(height(row("Sensore", "notifiche spente"), pages: NotificationPages(), width: 168) == one)
    #expect(height(row("Sensore molto lungo", "notifiche spente"), pages: NotificationPages(), width: 168) > one, "else both wrap")
  }

  /// Two arrows and their gaps take 104 pt of the engine; a range of nine rows needs about 45 of the rest to stay readable.
  @Test("the largest text leaves the pager its range")
  func pagerRoom() {
    #expect(164 / WatchContent.maxScale - Double(2 * PagerMetrics.touch) - 16 >= 44)
  }

  @Test("turning a page moves nothing below the list", arguments: widths)
  func pageHeight(width: CGFloat) throws {
    let content = try draw("alarm-armed")
    let list = try #require(firstPaged(content))
    let pages = NotificationPages()
    let first = height(content, pages: pages, width: width)
    pages.turn(list, by: 1)
    #expect(pages.book.page(of: list.key, in: list.pages) == 1)
    #expect(height(content, pages: pages, width: width) == first)
    pages.turn(list, by: 1)
    #expect(height(content, pages: pages, width: width) == first, "the short last page too")
  }

  /// The phone cuts a content at a height; the watch page scrolls, so nothing is cut.
  @Test("a content is never cut at a height")
  func noCap() throws {
    let tall = height(try draw("alarm-armed"), pages: NotificationPages(), width: 168, type: .accessibility3)
    #expect(tall > height(try draw("alarm-armed"), pages: NotificationPages(), width: 168))
    #expect(tall > CGFloat(NotificationContentLimits.maxHeight))
  }

  /// The root's padding is the phone card's inner margin: the view drops it, so a tree without it is no shorter.
  @Test("the view draws the content edge to edge", arguments: widths)
  func edgeToEdge(width: CGFloat) throws {
    let content = try draw("alarm-refused")
    let bare = WatchContent.edgeToEdge(content)
    #expect(bare != content, "the fixture has a padding to drop")
    #expect(height(content, pages: NotificationPages(), width: width) == height(bare, pages: NotificationPages(), width: width))
  }

  @Test("a long first line wraps to its end", arguments: widths, [true, false])
  func wholeText(width: CGFloat, opens: Bool) {
    func height(_ words: Int) -> CGFloat {
      let text = WatchContent.BodyText(text: Array(repeating: "balcony", count: words).joined(separator: " "), isSummary: true, opens: opens)
      let view = WatchBodyText(text: text, muted: .gray, open: {})
      return NSHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
    }
    #expect(height(1) > 0)
    #expect(height(60) > 8 * height(1))
    #expect(height(120) > 1.8 * height(60))
  }
}
