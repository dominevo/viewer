import Foundation
import Testing

@testable import PushKitCore

// The gauge reads any number field, not only a value source's range (planning#1386): a record or an item carries the
// fraction, so a source that knows a time window (a calendar's countdown) fills a ring without a one-off view.

private let en = ["en"]

private func design(bind: String, source: String = #"{"key":"cal","kind":"calendar","calendar":{}}"#) throws -> WidgetDesign {
  let json = """
    {"version":2,"place":"home","id":"g","name":"G","families":["accessoryCircular"],"sources":[\(source)],"tap":"open-app",
     "sizes":{"accessoryCircular":{"kind":"list","of":"cal.items","axis":"row","limit":1,
       "item":{"kind":"gauge","bind":"\(bind)","style":"ring","size":"m","ink":"data"}}}}
    """
  return try JSONDecoder().decode(WidgetDesign.self, from: Data(json.utf8))
}

private func fractions(_ draw: WidgetDraw) -> [Double?] {
  switch draw {
  case .stack(_, _, _, _, let children): return children.flatMap(fractions)
  case .gauge(let fraction, _, _, _, _): return [fraction]
  default: return []
  }
}

private func drawn(_ field: WidgetField?) throws -> [Double?] {
  var item: WidgetItem = [:]
  item["fraction"] = field
  let data = WidgetData(collections: ["cal.items": [item]])
  return fractions(WidgetInterpreter(design: try design(bind: "$.fraction"), data: data, languages: en).draw(.accessoryCircular))
}

@Suite("Gauge bound to a number field")
struct WidgetGaugeFieldTests {
  @Test("an item's number fills the ring, clamped to 0...1")
  func itemNumber() throws {
    #expect(try drawn(.number(0.4)) == [0.4])
    #expect(try drawn(.number(3)) == [1])
    #expect(try drawn(.number(-1)) == [0])
  }

  @Test("a field that is not a number draws the ring without an arc")
  func notANumber() throws {
    #expect(try drawn(.text("x")) == [nil])
    #expect(try drawn(nil) == [nil])
    #expect(try drawn(.number(.nan)) == [nil])
  }

  @Test("a record field binds the same way")
  func recordNumber() throws {
    let data = WidgetData(records: ["cal": ["fraction": .number(0.25)]])
    let draw = WidgetInterpreter(design: try design(bind: "cal.fraction"), data: data, languages: en)
      .resolve(.gauge(bind: "cal.fraction", style: .ring, size: .m, ink: .data, center: nil), item: nil)
    #expect(fractions(draw) == [0.25])
  }

  @Test("a value source still gives its own range")
  func valueSourceUnchanged() throws {
    let source = #"{"key":"main","kind":"device","deviceId":1,"range":{"min":{"kind":"fixed","value":0},"max":{"kind":"fixed","value":100}}}"#
    let data = WidgetData(values: ["main": WidgetValue(value: .number(50))])
    let draw = WidgetInterpreter(design: try design(bind: "main", source: source), data: data, languages: en)
      .resolve(.gauge(bind: "main", style: .ring, size: .m, ink: .data, center: nil), item: nil)
    #expect(fractions(draw) == [0.5])
  }

  @Test("a time window: 0 at its start, 1 at its end, clamped, nil without a length")
  func window() {
    let from = Date(timeIntervalSince1970: 1000)
    let to = from.addingTimeInterval(3600)
    #expect(WidgetGauge.fraction(now: from.addingTimeInterval(900), from: from, to: to) == 0.25)
    #expect(WidgetGauge.fraction(now: from.addingTimeInterval(-5), from: from, to: to) == 0)
    #expect(WidgetGauge.fraction(now: to.addingTimeInterval(5), from: from, to: to) == 1)
    #expect(WidgetGauge.fraction(now: from, from: from, to: from) == nil)
  }
}
