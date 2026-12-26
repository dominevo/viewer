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
private func height(_ draw: WidgetDraw, pages: NotificationPages, width: CGFloat, type: DynamicTypeSize = .large, repeats: Bool = false) -> CGFloat {
  let view = WatchContentView(draw: draw, pages: pages, repeats: repeats).environment(\.dynamicTypeSize, type).environment(\.colorScheme, .dark)
  return NSHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
}

/// A row of a name and a word on the right, and what it would be with a name alone.
private func row(_ name: String, _ note: String) -> WidgetDraw {
  func text(_ value: String, _ size: WidgetSize) -> WidgetDraw { .text(value, size: size, weight: .regular, ink: .foreground, lines: 1, shrink: false) }
  let slot = DrawSlot(width: 0, grow: true, align: .start, size: .m)
  return .stack(axis: .row, space: .m, align: .center, box: DrawBox(), children: [.slot(slot, text(name, .m)), text(note, .s)])
}

/// A row as an app lists it: a title over a detail, and a word on the right. `lines` is what the hub allows both.
private func entry(_ title: String, _ detail: String, lines: Int) -> WidgetDraw {
  func text(_ value: String, _ size: WidgetSize, _ ink: DrawInk, _ lines: Int) -> WidgetDraw {
    .text(value, size: size, weight: .regular, ink: ink, lines: lines, shrink: false)
  }
  let words = WidgetDraw.stack(
    axis: .column, space: .xs, align: .start, box: DrawBox(), children: [text(title, .m, .foreground, lines), text(detail, .s, .muted, lines)])
  let slot = DrawSlot(width: 0, grow: true, align: .start, size: .m)
  return .stack(axis: .row, space: .m, align: .center, box: DrawBox(), children: [.slot(slot, words), text("10:00", .s, .muted, 1)])
}

/// `count` characters of words, its last one told apart.
private func words(_ count: Int, _ last: String = "end") -> String {
  let filler = String(repeating: "watering the plants on the balcony ", count: count / 30 + 1)
  return String(filler.prefix(count - last.count - 1)) + " " + last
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

  /// planning#1607: the text is hidden, so what a row cut would be nowhere. The hub's own limit is for the phone's width.
  @Test("a row is whole when the notification's text is hidden, whatever the hub's limit", arguments: widths, [1, 2, 4])
  func wholeRows(width: CGFloat, lines: Int) {
    for row in [("Dentist", words(130)), (words(120), "Room 2"), (words(120), words(130)), (words(300), "Room 2")] {
      func high(_ lines: Int, repeats: Bool) -> CGFloat {
        height(entry(row.0, row.1, lines: lines), pages: NotificationPages(), width: width, repeats: repeats)
      }
      let whole = high(100, repeats: false)
      #expect(high(lines, repeats: true) == whole, "\(row)")
      #expect(high(1, repeats: false) < whole, "else the row is too short to tell")
      #expect(high(1, repeats: false) == high(2, repeats: false), "two lines where the text is shown")
    }
  }

  @Test("a title of 120 characters needs more than the hub's four lines on the narrowest watch")
  func longTitle() {
    let cut = height(entry(words(120), "Room 2", lines: 4), pages: NotificationPages(), width: 168)
    #expect(height(entry(words(120), "Room 2", lines: 4), pages: NotificationPages(), width: 168, repeats: true) > cut + 8)
  }

  @Test("the rows render to a PNG", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  func pictures() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let list = WidgetDraw.stack(
      axis: .column, space: .m, align: .start, box: DrawBox(),
      children: [
        entry("Dentist", words(130), lines: 1), .divider(axis: .column), entry(words(120), "Room 2", lines: 4), .divider(axis: .column),
        entry("Team meeting", "Room 1", lines: 1),
      ])
    let view = HStack(alignment: .top, spacing: 16) {
      ForEach(widths, id: \.self) { width in
        ForEach([false, true], id: \.self) { repeats in
          WatchContentView(draw: list, pages: NotificationPages(), repeats: repeats).frame(width: width).padding(8).background(Color.black)
        }
      }
    }
    try writePNG(
      view.padding(16).background(Color.gray).environment(\.colorScheme, .dark),
      to: URL(fileURLWithPath: path).appendingPathComponent("watch-rows.png"))
  }

  /// The figures of a notification (planning#1627): four of them, each a value, a label and a second line.
  private func figures(_ labels: [String]) -> WidgetDraw {
    func text(_ value: String, _ size: WidgetSize, _ ink: DrawInk, _ lines: Int) -> WidgetDraw {
      .slot(
        DrawSlot(width: 0, grow: true, align: .center, size: size),
        .text(value, size: size, weight: .regular, ink: ink, lines: lines, shrink: true))
    }
    var even = DrawBox()
    even.even = true
    let cells = labels.map { label in
      WidgetDraw.stack(
        axis: .column, space: .xs, align: .center, box: DrawBox(),
        children: [text("24", .xl, .foreground, 1), text(label, .s, .muted, 2)])
    }
    return .grid(cols: labels.count, space: .m, box: even, children: cells)
  }

  @Test("four figures are two by two on the watch, three stay on one row", arguments: widths)
  func figureRows(width: CGFloat) {
    func high(_ count: Int) -> CGFloat { height(figures(Array(repeating: "cars", count: count)), pages: NotificationPages(), width: width) }
    #expect(high(4) > 1.8 * high(3))
    #expect(high(3) == high(1), "one row")
  }

  @Test("a word of a figure shrinks instead of breaking in the middle", arguments: widths, [false, true])
  func wholeWords(width: CGFloat, repeats: Bool) {
    func high(_ label: String) -> CGFloat {
      height(figures([label, label, label]), pages: NotificationPages(), width: width, repeats: repeats)
    }
    #expect(high("photographed") <= high("cars"), "one word is one line")
    #expect(high("cars parked here now") > high("cars"), "words still wrap between them")
  }

  @Test("a word of a row that wraps shrinks instead of breaking in the middle", arguments: [false, true])
  func wholeRowWords(repeats: Bool) {
    func high(_ state: String) -> CGFloat {
      let time = DrawSlot(width: 11, grow: false, align: .start, size: .s)
      let name = DrawSlot(width: 0, grow: true, align: .start, size: .m)
      func text(_ value: String, _ size: WidgetSize) -> WidgetDraw {
        .text(value, size: size, weight: .regular, ink: .foreground, lines: 1, shrink: false)
      }
      let row = WidgetDraw.stack(
        axis: .row, space: .m, align: .center, box: DrawBox(),
        children: [.slot(time, text("17:55", .s)), .slot(name, text(state, .m)), text("2 cars", .s)])
      return height(row, pages: NotificationPages(), width: 168, repeats: repeats)
    }
    #expect(high("Occupied") <= high("Free now"), "two words take two lines, one word takes one")
    #expect(high("Occupied") < high("Free of cars"))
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
