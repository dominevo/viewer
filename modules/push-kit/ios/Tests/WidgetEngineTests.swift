import Foundation
import Testing

@testable import PushKitCore

// The v2 widget engine (planning#1399): the document, the interpreter, the sources and the presets. The preset documents
// under `Fixtures/presets` are the ones the hub ships for each preset id, so a design that decodes here is a design the
// widget can draw.

private let en = ["en"]
private let locale = Locale(identifier: "en_US")

private func presetURL(_ name: String, file: StaticString = #filePath) -> URL {
  URL(fileURLWithPath: "\(file)").deletingLastPathComponent().appendingPathComponent("Fixtures/presets/\(name).json")
}

/// The calendar presets live in Core (the widget needs them); the others are the hub's, kept as fixtures.
private func calendarOptions(_ name: String) -> WidgetCalendarOptions? {
  switch name {
  case "calendar-agenda": return WidgetCalendarOptions(view: .agenda)
  case "calendar-month": return WidgetCalendarOptions(view: .month, weekNumbers: true, palette: .mono)
  default: return nil
  }
}

private func presetData(_ name: String) throws -> Data {
  if let options = calendarOptions(name) { return Data(WidgetCalendarPresets.document(id: "p-\(name)", options: options).utf8) }
  return try Data(contentsOf: presetURL(name))
}

private func preset(_ name: String) throws -> WidgetDesign {
  try JSONDecoder().decode(WidgetDesign.self, from: presetData(name))
}

private let presetNames = [
  "device-state", "value", "gauge", "multi", "camera-snapshot", "calendar-agenda", "calendar-month", "running", "tiles",
  "metric",
]

private func interpreter(_ design: WidgetDesign, _ data: WidgetData) -> WidgetInterpreter {
  WidgetInterpreter(design: design, data: data, locale: locale, languages: en)
}

/// Every draw node of a tree, parent first.
private func flatten(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(flatten)
  case .slot(_, let child): return flatten(child)
  case .gauge(_, _, _, _, let center): return [draw] + (center.map(flatten) ?? [])
  case .fitting(let choices): return choices.first.map(flatten) ?? []
  case .faceValue(let center, _): return [draw] + flatten(center)
  case .button(_, _, let child): return [draw] + flatten(child)
  case .spans(let spans): return [draw] + spans.cells.flatMap { flatten($0.head) }
  default: return [draw]
  }
}

private func texts(_ draw: WidgetDraw) -> [String] {
  flatten(draw).flatMap { node -> [String] in
    switch node {
    case .text(let value, _, _, _, _, _, _): return [value]
    case .spans(let spans): return spans.bars.map(\.title)
    default: return []
    }
  }
}

@Suite("Widget document")
struct WidgetDocumentTests {
  @Test("every preset decodes with a bounded tree for each family it declares", arguments: presetNames)
  func presetsDecode(name: String) throws {
    let design = try preset(name)
    #expect(design.version == 2)
    #expect(!design.families.isEmpty)
    for family in design.families {
      let found = design.tree(for: family)
      #expect(found != nil, "\(name) has no tree for \(family)")
      guard let tree = found else { continue }
      #expect(tree.count <= WidgetBounds.maxNodes)
      #expect(!containsNotice(tree), "\(name) \(family) holds a node this build cannot draw")
      // Bounding must not have clipped it: the tree as written is the tree that was kept.
      #expect(try writtenTree(name, family) == tree, "\(name) \(family) is past the bounds and was cut")
    }
  }

  private func writtenTree(_ name: String, _ family: WidgetSizeClass) throws -> WidgetNode? {
    let root = try #require(JSONSerialization.jsonObject(with: presetData(name)) as? [String: Any])
    let sizes = try #require(root["sizes"] as? [String: Any])
    guard let raw = sizes[family.rawValue] else { return nil }
    return try JSONDecoder().decode(WidgetNode.self, from: JSONSerialization.data(withJSONObject: raw))
  }

  private func containsNotice(_ node: WidgetNode) -> Bool {
    switch node {
    case .unsupported: return true
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.contains(where: containsNotice)
    case .list(_, _, _, _, _, _, _, let item, let overflow, let empty):
      return [item, overflow, empty].compactMap { $0 }.contains(where: containsNotice)
    case .gauge(_, _, _, _, let center, _, _): return center.map(containsNotice) ?? false
    case .button(_, _, let child): return containsNotice(child)
    default: return false
    }
  }

  @Test("a design of another version is refused, never half read")
  func versionIsExact() {
    let v1 = #"{"version":1,"id":"x","name":"x","families":["small"],"template":"value","bindings":[]}"#
    #expect(throws: DecodingError.self) { try JSONDecoder().decode(WidgetDesign.self, from: Data(v1.utf8)) }
  }

  @Test("an unknown node kind is a notice and an unknown source kind is tolerated")
  func unknownIsTolerated() throws {
    let json = """
      {"version":2,"place":"home","id":"x","name":"X","families":["small"],
       "sources":[{"key":"a","kind":"hologram"},{"key":"b","kind":"device","deviceId":5}],
       "sizes":{"small":{"kind":"column","children":[{"kind":"teleporter"},{"kind":"text","text":"ok"}]}}}
      """
    let design = try JSONDecoder().decode(WidgetDesign.self, from: Data(json.utf8))
    #expect(design.sources.count == 2)
    guard case .stack(_, _, _, _, let children)? = design.tree(for: .small) else {
      Issue.record("no tree")
      return
    }
    #expect(children.first == .unsupported("teleporter"))
    let notice = WidgetText.unsupported(preferredLanguages: en)
    #expect(texts(interpreter(design, WidgetData()).draw(.small)).contains("ok"))
    #expect(flatten(interpreter(design, WidgetData()).draw(.small)).contains(.notice(notice)))
  }

  @Test("a tree past the bounds is cut, a list limit and a grid column count are clamped")
  func boundsAreEnforced() throws {
    var nested = #"{"kind":"text","text":"leaf"}"#
    for _ in 0..<12 { nested = #"{"kind":"column","children":["# + nested + "]}" }
    let wide = (0..<100).map { _ in #"{"kind":"text","text":"n"}"# }.joined(separator: ",")
    let json = """
      {"version":2,"place":"home","id":"x","name":"X","families":["small","medium"],"sources":[],
       "sizes":{"small":\(nested),"medium":{"kind":"column","children":[\(wide)]}}}
      """
    let design = try JSONDecoder().decode(WidgetDesign.self, from: Data(json.utf8))
    let small = try #require(design.tree(for: .small))
    let medium = try #require(design.tree(for: .medium))
    #expect(small.count <= WidgetBounds.maxDepth)
    #expect(medium.count <= WidgetBounds.maxNodes)
    let list = try JSONDecoder().decode(
      WidgetNode.self, from: Data(#"{"kind":"list","of":"a.b","limit":99,"item":{"kind":"spacer"}}"#.utf8))
    guard case .list(_, _, _, let limit, _, _, _, _, _, _) = list else {
      Issue.record("not a list")
      return
    }
    #expect(limit == WidgetBounds.maxListLimit)
  }

  @Test("the generic size classes and the native ones find each other, the accessories have no twin")
  func sizeClassLookup() throws {
    let design = try preset("device-state")
    #expect(design.tree(for: .s) == design.tree(for: .small))
    #expect(design.tree(for: .accessoryCircular) != nil)
    #expect(design.tree(for: .large) == nil)
    let dashboard = WidgetDesign(id: "d", name: "D", families: [.s], sources: [], sizes: [.s: .spacer])
    #expect(dashboard.tree(for: .small) == .spacer)
  }

  @Test("a design written back is the design that was read, trees included")
  func roundTrip() throws {
    for name in presetNames {
      let design = try preset(name)
      let list = WidgetDesignList(designs: [design], slot: "hub-a")
      let bytes = try #require(list.encode())
      let back = try #require(WidgetDesignList.decode(bytes))
      #expect(back == list, "\(name) changed on the way through the app")
    }
  }
}

@Suite("Widget presets")
struct WidgetPresetDrawTests {
  @Test("device-state draws the state word, the name and the design icon")
  func deviceState() throws {
    let design = try preset("device-state")
    let data = WidgetData(values: ["main": WidgetValue(value: .text("locked"))])
    let draw = interpreter(design, data).draw(.small)
    #expect(texts(draw) == ["Front door", WidgetText.state("locked", preferredLanguages: en)])
    #expect(flatten(draw).contains(.icon(key: "lock", size: .xl, ink: .role(.success))) || flatten(draw).contains { if case .icon(let key, _, _) = $0 { return key == "lock" } else { return false } })
    #expect(texts(interpreter(design, data).draw(.accessoryInline)) == [WidgetText.state("locked", preferredLanguages: en)])
  }

  @Test("a state with no value is the dash, never a made-up word")
  func missingValueIsDash() throws {
    let design = try preset("device-state")
    let data = WidgetData(values: ["main": .missing(.readFailed)])
    #expect(texts(interpreter(design, data).draw(.small)).last == WidgetFormatter.dash)
  }

  @Test("value draws the measurement in the source's unit and precision; the circular one draws the bare number")
  func value() throws {
    let design = try preset("value")
    let reading = WidgetValue(value: .number(21.54), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1))
    let data = WidgetData(values: ["main": reading])
    #expect(texts(interpreter(design, data).draw(.small)).last == "21.5°C")
    #expect(texts(interpreter(design, data).draw(.accessoryCircular)) == ["21.5"])
  }

  @Test("gauge fills the fraction between a fixed minimum and a source-bound maximum")
  func gauge() throws {
    let design = try preset("gauge")
    let data = WidgetData(values: ["main": WidgetValue(value: .number(512)), "cap": WidgetValue(value: .number(1000))])
    let draw = interpreter(design, data).draw(.small)
    let fractions = flatten(draw).compactMap { node -> Double? in
      if case .gauge(let fraction, _, _, _, _) = node { return fraction }
      return nil
    }
    #expect(fractions == [0.512])
    #expect(texts(draw).contains("512"))
  }

  @Test("a gauge whose maximum could not be read draws the value without an arc")
  func gaugeWithoutMaximum() throws {
    let design = try preset("gauge")
    let data = WidgetData(values: ["main": WidgetValue(value: .number(512)), "cap": .missing(.readFailed)])
    let fractions = flatten(interpreter(design, data).draw(.small)).compactMap { node -> Double?? in
      if case .gauge(let fraction, _, _, _, _) = node { return .some(fraction) }
      return nil
    }
    #expect(fractions == [nil])
  }

  @Test("multi draws one captioned row per source, each in its own unit")
  func multi() throws {
    let design = try preset("multi")
    let data = WidgetData(values: [
      "a": WidgetValue(value: .text("locked")),
      "b": WidgetValue(value: .number(21.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1)),
      "c": WidgetValue(value: .number(48), quantity: nil, display: WidgetValueDisplay(unit: "%", precision: 0)),
    ])
    let all = texts(interpreter(design, data).draw(.medium))
    #expect(all == ["House", "Door", WidgetText.state("locked", preferredLanguages: en), "Living", "21.5°C", "Humidity", "48%"])
    #expect(texts(interpreter(design, data).draw(.small)).count == 4)
  }

  @Test("a camera draws its picture, or its placeholder when it has none")
  func camera() throws {
    let design = try preset("camera-snapshot")
    let picture = Data([0xFF, 0xD8, 0x01])
    #expect(flatten(interpreter(design, WidgetData(pictures: ["cam": picture])).draw(.small)).contains(.image(picture)))
    #expect(flatten(interpreter(design, WidgetData()).draw(.small)).contains(.image(nil)))
  }
}

@Suite("Widget engine sources")
struct WidgetSourceTests {
  @Test("a list longer than its limit gives its last slot to the +N mark")
  func overflowRule() throws {
    let design = try preset("calendar-agenda")
    let rows = (1...8).map { WidgetItem(dictionaryLiteral: ("title", .text("E\($0)")), ("when", .text("09:00")), ("color", .color("#ff0000"))) }
    let data = WidgetData(records: ["cal": ["title": .text("May"), "banner": .text("")]], collections: ["cal.rows": rows])
    let all = texts(interpreter(design, data).draw(.medium))
    #expect(all.filter { $0.hasPrefix("E") }.count == 4)
    #expect(all.contains("+4"))
  }

  @Test("an empty collection draws the preset's empty node")
  func emptyNode() throws {
    let design = try preset("calendar-agenda")
    let data = WidgetData(records: ["cal": ["title": .text("May"), "banner": .text(""), "emptyText": .text("Nothing planned")]])
    #expect(texts(interpreter(design, data).draw(.medium)).contains("Nothing planned"))
  }

  @Test("the calendar source builds the day grid, the weekday head and the calendars' own colours")
  func calendarSource() throws {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    calendar.firstWeekday = 2
    let now = Date(timeIntervalSince1970: 1_780_000_000)  // a Friday
    let config = CalendarFixture.picking(.month)
    let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
    let start = calendar.date(byAdding: .hour, value: 10, to: calendar.startOfDay(for: now))!
    let event = CalendarEventItem(
      id: "1", calendarId: "c", source: .hub, title: "Dentist", start: start, end: start.addingTimeInterval(3600), allDay: false,
      colorHex: "#336699")
    let load = CalendarLoad(
      calendars: [], reads: [period.rangeKey: .answered([event], truncated: false)], cached: [:], paired: true)
    let snapshot = CalendarSnapshot.make(
      config: config, size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
    let design = try preset("calendar-month")
    let options = try #require(design.source("cal")?.calendar)
    let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
    #expect(data.collections["cal.weekdays"]?.count == 7)
    #expect((data.collections["cal.days"]?.count ?? 0) % 7 == 0)
    #expect(data.collections["cal.weeks"]?.count == (data.collections["cal.days"]?.count ?? 0) / 7)
    #expect(data.mono)
    let draw = interpreter(design, data).draw(.large)
    #expect(texts(draw).contains("Dentist"))
    // The mono palette: the event takes the design's accent, not its calendar's colour.
    #expect(!flatten(draw).contains { if case .text(_, _, _, .hex, _, _, _) = $0 { return true } else { return false } })
    let bars = flatten(draw).flatMap { node -> [DrawSpanBar] in if case .spans(let spans) = node { return spans.bars } else { return [] } }
    #expect(bars.count == 1)
    #expect(!bars.contains { if case .hex = $0.ink { return true } else { return false } })
    #expect(texts(draw).contains { Int($0) != nil && (1...53).contains(Int($0)!) })
  }

  @Test("with the calendars' own colours an event is inked with the colour it carries")
  func dataInk() throws {
    let design = try preset("calendar-agenda")
    let rows = [WidgetItem(dictionaryLiteral: ("title", .text("A")), ("when", .text("09:00")), ("color", .color("#336699")))]
    let draw = interpreter(design, WidgetData(records: ["cal": [:]], collections: ["cal.rows": rows])).draw(.medium)
    #expect(flatten(draw).contains(.swatch(ink: .hex("#336699"), size: .xs)))
  }

  @Test("a running timer item is drawn as a live timer, a tile as the common tile")
  func timersAndTiles() throws {
    let end = Date(timeIntervalSince1970: 1_800_000_000)
    let running = try preset("running")
    let item: WidgetItem = ["title": .text("Washer"), "icon": .text("washing-machine"), "tone": .ink(.success), "timer": .countdown(end)]
    let draw = interpreter(running, WidgetData(collections: ["run.items": [item]])).draw(.medium)
    #expect(flatten(draw).contains(.timer(end, countdown: true, size: .m, weight: .semibold, ink: .role(.success))))
    let tiles = try preset("tiles")
    let tile: WidgetItem = ["name": .text("Door"), "stateText": .text("Locked")]
    #expect(flatten(interpreter(tiles, WidgetData(collections: ["t.items": [tile]])).draw(.medium)).contains(.tile(tile)))
  }

  @Test("a node metric preset draws its figure and no line; a refusal draws the dash")
  func metricPreset() throws {
    let design = try preset("metric")
    let value = WidgetValue(value: .number(42), quantity: nil, series: [1, 5, 3])
    let ok = flatten(interpreter(design, WidgetData(values: ["cpu": value])).draw(.medium))
    #expect(!ok.contains { if case .sparkline = $0 { return true } else { return false } })
    #expect(texts(.stack(axis: .column, space: .none, align: .start, box: DrawBox(), children: ok)).contains("42%"))
    let refused = flatten(interpreter(design, WidgetData(values: ["cpu": .missing(.notVisible)])).draw(.medium))
    #expect(texts(.stack(axis: .column, space: .none, align: .start, box: DrawBox(), children: refused)).contains(WidgetFormatter.dash))
  }

  @Test("a sparkline node draws its series; a refusal draws the dash")
  func sparkline() throws {
    let design = try JSONDecoder().decode(WidgetDesign.self, from: Data("""
      {"version":2,"place":"home","id":"p-spark","name":"Spark","families":["medium"],
       "sources":[{"key":"cpu","kind":"node-metric","nodeId":"hub","metric":"cpu","format":{"unit":"%","precision":0}}],
       "sizes":{"medium":{"kind":"column","children":[
         {"kind":"value","bind":"cpu","size":"xl"},
         {"kind":"sparkline","bind":"cpu","ink":"accent","size":"l"}]}}}
      """.utf8))
    let value = WidgetValue(value: .number(42), quantity: nil, series: [1, 5, 3])
    let ok = flatten(interpreter(design, WidgetData(values: ["cpu": value])).draw(.medium))
    #expect(ok.contains(.sparkline(DrawSparkline(points: [1, 5, 3]), ink: .role(.primary), size: .l)))
    #expect(texts(.stack(axis: .column, space: .none, align: .start, box: DrawBox(), children: ok)).contains("42%"))
    let refused = flatten(interpreter(design, WidgetData(values: ["cpu": .missing(.notVisible)])).draw(.medium))
    #expect(!refused.contains { if case .sparkline = $0 { return true } else { return false } })
    #expect(texts(.stack(axis: .column, space: .none, align: .start, box: DrawBox(), children: refused)).contains(WidgetFormatter.dash))
  }

  @Test("only value sources are asked of the hub, and a node metric names its node")
  func readItems() throws {
    let design = try preset("metric")
    let asked = design.sources.filter { $0.kind.readsValue }
    #expect(asked.count == 1)
    let item = asked[0].readItem
    #expect(item["source"] as? String == "node-metric")
    #expect(item["nodeId"] as? String == "hub")
    #expect(item["metric"] as? String == "cpu")
    let calendar = try preset("calendar-agenda")
    #expect(calendar.sources.filter { $0.kind.readsValue }.isEmpty)
  }
}
