import Foundation
import Testing

@testable import PushKitCore

// The `spans` leaf (planning#1728): bars that cover one column or several over a row of cells, packed in lanes. The lanes a
// row has room for come from its height; what does not fit is counted per column.

private func bar(_ title: String, _ from: Int, _ to: Int, opens: Bool = true, closes: Bool = true) -> DrawSpanBar {
  DrawSpanBar(title: title, ink: .foreground, from: from, to: to, opens: opens, closes: closes)
}

private func shown(_ packed: DrawSpans.Packed) -> [String] { packed.bars.map { "\($0.bar.title)@\($0.lane)" } }

@Suite("Spans packing")
struct WidgetSpansPackingTests {
  @Test("each bar takes the first lane free over all its columns, in the order given")
  func firstFreeLane() {
    let packed = DrawSpans.pack([bar("Fair", 0, 4), bar("Gym", 0, 0), bar("Yoga", 3, 3), bar("Paper", 5, 5)], lanes: 3)
    #expect(shown(packed) == ["Fair@0", "Gym@1", "Yoga@1", "Paper@0"])
    #expect(packed.more.isEmpty)
  }

  @Test("bars that fill every lane exactly are all drawn, with no count")
  func exactFit() {
    let packed = DrawSpans.pack([bar("A", 2, 2), bar("B", 2, 2), bar("C", 2, 2)], lanes: 3)
    #expect(shown(packed) == ["A@0", "B@1", "C@2"] && packed.more.isEmpty)
  }

  @Test("a column with too many gives its last lane to the count of what it leaves out")
  func overflow() {
    let packed = DrawSpans.pack([bar("Fair", 0, 4), bar("A", 2, 2), bar("B", 2, 2), bar("C", 2, 2)], lanes: 3)
    #expect(shown(packed) == ["Fair@0", "A@1"])
    #expect(packed.more == [2: 2])
  }

  @Test("a long bar that gives way to a count is counted in every column it covers")
  func longBarHidden() {
    let packed = DrawSpans.pack([bar("A", 0, 1), bar("B", 0, 1), bar("C", 1, 1)], lanes: 2)
    #expect(shown(packed) == ["A@0"])
    #expect(packed.more == [0: 1, 1: 2])
  }

  @Test("the count never shares its lane with a bar of the same column")
  func countIsAlone() {
    let bars = (0..<7).flatMap { day in (0..<(day % 5)).map { bar("\(day)-\($0)", day, min(6, day + $0 % 3)) } }
    for lanes in 1...5 {
      let packed = DrawSpans.pack(bars, lanes: lanes)
      for (column, count) in packed.more {
        #expect(!packed.bars.contains { $0.lane == lanes - 1 && $0.bar.from <= column && column <= $0.bar.to }, "\(lanes) lanes, column \(column)")
        let drawn = packed.bars.filter { $0.bar.from <= column && column <= $0.bar.to }.count
        #expect(drawn + count == bars.filter { $0.from <= column && column <= $0.to }.count)
      }
      for column in 0..<7 where packed.more[column] == nil {
        #expect(packed.bars.filter { $0.bar.from <= column && column <= $0.bar.to }.count == bars.filter { $0.from <= column && column <= $0.to }.count)
      }
    }
  }

  @Test("no room for a lane draws no bar and no count")
  func noRoom() {
    let packed = DrawSpans.pack([bar("A", 0, 0)], lanes: 0)
    #expect(packed.bars.isEmpty && packed.more.isEmpty)
  }

  @Test("a week row 57 points tall holds three lanes, a shorter one fewer")
  func lanesOfHeight() {
    #expect(DrawSpans.lanes(height: 57) == 3)
    #expect(DrawSpans.lanes(height: 47) == 2)
    #expect(DrawSpans.lanes(height: 29) == 1)
    #expect(DrawSpans.lanes(height: 20) == 0)
  }
}

@Suite("Spans node")
struct WidgetSpansNodeTests {
  private let json = """
    {"version":2,"place":"home","id":"s","name":"S","families":["large"],"sources":[{"key":"cal","kind":"calendar","calendar":{"view":"month"}}],
     "tap":"open-app","sizes":{"large":{"kind":"spans","cells":"cal.cells","of":"cal.bars","item":{"kind":"text","bind":"$.label"}}}}
    """

  private func draw(cells: [WidgetItem], bars: [WidgetItem]) throws -> DrawSpans {
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
    var data = WidgetData()
    data.collections = ["cal.cells": cells, "cal.bars": bars]
    guard case .spans(let spans) = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"]).draw(.large) else {
      Issue.record("not spans")
      return DrawSpans(cells: [], bars: [])
    }
    return spans
  }

  private func cell(_ label: String, link: String? = nil) -> WidgetItem {
    var item: WidgetItem = ["label": .text(label), "spoken": .text("day \(label)")]
    if let link { item["link"] = .text(link) }
    return item
  }

  @Test("a cell keeps its template, its address and what is said of it; a bar its colour, columns and ends")
  func resolves() throws {
    let spans = try draw(
      cells: [cell("1", link: "day:1"), cell("2")],
      bars: [["title": .text("Trip"), "color": .color("#336699"), "from": .number(0), "to": .number(1), "opens": .flag(false), "closes": .flag(true)]])
    #expect(spans.cells.map(\.link) == ["day:1", nil])
    #expect(spans.cells.map(\.spoken) == ["day 1", "day 2"])
    #expect(spans.bars == [DrawSpanBar(title: "Trip", ink: .hex("#336699"), from: 0, to: 1, opens: false, closes: true)])
  }

  @Test("a bar outside the cells is cut to them, one that touches none is dropped, and cells stop at seven")
  func bounds() throws {
    func bar(_ from: Double, _ to: Double) -> WidgetItem { ["title": .text("T"), "from": .number(from), "to": .number(to)] }
    let spans = try draw(cells: (0..<9).map { cell("\($0)") }, bars: [bar(-1, 20), bar(8, 9), bar(3, 2)])
    #expect(spans.cells.count == 7)
    #expect(spans.bars.map { [$0.from, $0.to] } == [[0, 6]])
  }

  @Test("a column too large for a number of cells names none")
  func absurdColumn() throws {
    let spans = try draw(cells: [cell("1"), cell("2")], bars: [["title": .text("T"), "from": .number(0), "to": .number(1e300)]])
    #expect(spans.bars.isEmpty)
  }

  @Test("the node survives being written back, and a build without it is told by its kind")
  func roundTrip() throws {
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
    let again = try JSONDecoder.widget().decode(WidgetDesign.self, from: JSONEncoder().encode(design))
    #expect(again == design)
    let broken = json.replacingOccurrences(of: #""of":"cal.bars","#, with: "")
    #expect(try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(broken.utf8)).sizes[.large] == .unsupported("spans"))
  }
}
