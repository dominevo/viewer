import Foundation
import Testing

@testable import PushKitCore

// The calendar presets (planning#1399): every view laid out for every size class from the same source fields, and the
// generic `timeline` leaf the day view uses. What is asserted is what the interpreter draws from a real snapshot.

private let en = ["en"]
private let locale = Locale(identifier: "en_US")
private let allViews: [CalendarViewKind] = [.agenda, .week, .month, .day]
private let allSizes: [WidgetSizeClass] = [.small, .medium, .large, .accessoryRectangular, .accessoryCircular, .accessoryInline]

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

private func flat(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(flat)
  case .slot(_, let child): return flat(child)
  case .gauge(_, _, _, _, let center): return [draw] + (center.map(flat) ?? [])
  case .button(_, _, let child): return [draw] + flat(child)
  default: return [draw]
  }
}

private func words(_ draw: WidgetDraw) -> [String] {
  flat(draw).compactMap { if case .text(let value, _, _, _, _, _, _) = $0 { return value } else { return nil } }
}

/// A Thursday in 2026, half past eleven in the morning UTC.
private let now = utc().startOfDay(for: Date(timeIntervalSince1970: 1_780_000_000)).addingTimeInterval(11.5 * 3600)

private func event(_ id: String, _ title: String, hour: Double, hours: Double, allDay: Bool = false, color: String = "#336699") -> CalendarEventItem {
  let day = utc().startOfDay(for: now)
  let start = day.addingTimeInterval(hour * 3600)
  return CalendarEventItem(
    id: id, calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(hours * 3600), allDay: allDay,
    colorHex: color)
}

/// What the widget draws for `view` at `sizeClass`, from the given events.
private func draw(
  _ view: CalendarViewKind, _ sizeClass: WidgetSizeClass, events: [CalendarEventItem]
) -> (WidgetDraw, WidgetData) {
  let calendar = utc()
  let options = WidgetCalendarOptions(view: view)
  let design = WidgetCalendarPresets.design(id: "cal", options: options)
  let lock = sizeClass.rawValue.hasPrefix("accessory")
  let size: CalendarSize = sizeClass == .medium ? .medium : (sizeClass == .large ? .large : .small)
  let kind = lock ? CalendarViewKind.agenda : size.effective(view)
  let period = CalendarPeriods.period(kind: kind, now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let config = CalendarFixture.picking(view)
  let snapshot =
    lock
    ? CalendarSnapshot.lockScreen(config: config, now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
    : CalendarSnapshot.make(config: config, size: size, offset: 0, now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
  let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
  return (WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(sizeClass), data)
}

@Suite("Calendar presets")
struct WidgetCalendarPresetTests {
  @Test("every view has a tree for every size class, inside the bounds and with nothing the build cannot draw",
        arguments: allViews)
  func everyViewEverySize(view: CalendarViewKind) throws {
    let json = WidgetCalendarPresets.document(id: "cal", options: WidgetCalendarOptions(view: view))
    let state = WidgetDecodeGuard()
    let decoder = JSONDecoder()
    decoder.userInfo[.widgetGuard] = state
    let design = try decoder.decode(WidgetDesign.self, from: Data(json.utf8))
    #expect(state.refused == 0, "\(view) is past the bounds")
    for size in allSizes {
      let tree = try #require(design.tree(for: size), "\(view) has no tree for \(size)")
      #expect(tree.count <= WidgetBounds.maxNodes)
      let drawn = WidgetInterpreter(design: design, data: WidgetData(), locale: locale, languages: en).draw(size)
      #expect(!flat(drawn).contains { if case .notice = $0 { return true } else { return false } }, "\(view) \(size) draws a notice")
    }
  }

  @Test("the week view draws a column per day with its weekday, its events, and today as a primary circle")
  func week() {
    let (drawn, _) = draw(.week, .medium, events: [event("1", "Standup", hour: 9, hours: 1), event("2", "Dentist", hour: 15, hours: 1)])
    let shown = words(drawn)
    #expect(["M", "T", "W", "F", "S"].allSatisfy(shown.contains))
    #expect(shown.contains("Standup") && shown.contains("Dentist"))
    #expect(flat(drawn).contains { if case .text(_, _, _, .onPicture, _, _, _) = $0 { return true } else { return false } })
    #expect(
      flat(drawn).contains { if case .stack(_, _, _, let box, _) = $0 { return box.fill == .role(.primary) && box.shape == .circle } else { return false } })
  }

  @Test("the day view puts the timed events on the axis, side by side where they overlap, with the now marker")
  func day() {
    let events = [
      event("1", "Planning", hour: 9, hours: 2), event("2", "Call", hour: 10, hours: 1, color: "#aa3300"),
      event("3", "Lunch", hour: 13, hours: 1), event("4", "Holiday", hour: 0, hours: 24, allDay: true),
    ]
    let (drawn, _) = draw(.day, .medium, events: events)
    guard let timeline = flat(drawn).first(where: { if case .timeline = $0 { return true } else { return false } }),
      case .timeline(let items, let ticks, let from, let to, let marker, _) = timeline
    else {
      Issue.record("no timeline")
      return
    }
    #expect(items.map(\.title) == ["Planning", "Call", "Lunch"])
    #expect(items.map(\.lane) == [0, 1, 0])
    #expect(items.map(\.lanes) == [2, 2, 1])
    #expect(items[1].ink == .hex("#aa3300"))
    #expect(from == 8 * 60 && to == 15 * 60)
    #expect(items[0].start == 9 * 60 && items[0].end == 11 * 60)
    #expect(marker == 11.5 * 60)
    #expect(ticks.first == DrawTick(at: 8 * 60, label: "8"))
    #expect(words(drawn).contains("Holiday"))
  }

  @Test("another day than today has no now marker")
  func noMarkerOffToday() {
    let calendar = utc()
    let options = WidgetCalendarOptions(view: .day)
    let period = CalendarPeriods.period(kind: .day, now: now, offset: 1, calendar: calendar)
    let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered([], truncated: false)], cached: [:], paired: true)
    let snapshot = CalendarSnapshot.make(
      config: CalendarFixture.picking(.day), size: .medium, offset: 1, now: now, calendar: calendar, locale: locale, load: load,
      phone: [], phoneRead: false)
    let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
    #expect(data.records["cal"]?["axisNow"] == nil)
    #expect(data.records["cal"]?["axisFrom"] == .number(8 * 60))
  }

  @Test("the lock screen: the next events, the day of the month, and the inline line")
  func lockScreen() {
    let events = [event("1", "Standup", hour: 12, hours: 1), event("2", "Dentist", hour: 15, hours: 1)]
    guard case .schedule(let rectangular) = draw(.agenda, .accessoryRectangular, events: events).0 else {
      Issue.record("no schedule")
      return
    }
    #expect(rectangular.rows.map(\.title) == ["Standup", "Dentist"])
    let circular = words(draw(.agenda, .accessoryCircular, events: events).0)
    #expect(circular.contains("Thu") && circular.contains(String(utc().component(.day, from: now))))
    let inline = words(draw(.agenda, .accessoryInline, events: events).0)
    #expect(inline.contains("Standup"))
    #expect(!inline.contains("Dentist"))
  }

  @Test("a view the size does not fit draws the view the snapshot was built with")
  func fallbackView() {
    // Month asked at a small size: the snapshot is the agenda's, so the tree must be the agenda's.
    let (drawn, _) = draw(.month, .small, events: [event("1", "Standup", hour: 11, hours: 1)])
    #expect(words(drawn).contains("Standup"))
  }
}

@Suite("Timeline leaf")
struct WidgetTimelineTests {
  private func design() throws -> WidgetDesign {
    let json = """
      {"version":2,"place":"home","id":"t","name":"T","families":["medium"],"sources":[],
       "sizes":{"medium":{"kind":"timeline","of":"t.items","ticks":"t.ticks","from":"t.from","to":"t.to","now":"t.now"}}}
      """
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
  }

  private func item(_ start: Double, _ end: Double) -> WidgetItem {
    ["title": .text("\(Int(start))"), "start": .number(start), "end": .number(end), "color": .color("#112233")]
  }

  @Test("overlapping items share a group's columns, a later item starts a new group")
  func lanes() throws {
    let rows = [item(0, 30), item(10, 20), item(15, 40), item(50, 60)]
    let data = WidgetData(records: ["t": ["from": .number(0), "to": .number(60)]], collections: ["t.items": rows])
    guard case .timeline(let items, _, _, _, _, _) = WidgetInterpreter(design: try design(), data: data, languages: en).draw(.medium) else {
      Issue.record("no timeline")
      return
    }
    #expect(items.map(\.lane) == [0, 1, 2, 0])
    #expect(items.map(\.lanes) == [3, 3, 3, 1])
  }

  @Test("an item with no start or end is skipped, and the items are bounded")
  func bounded() throws {
    var rows = (0..<40).map { item(Double($0), Double($0) + 1) }
    rows.append(["title": .text("broken")])
    let data = WidgetData(records: ["t": ["from": .number(0), "to": .number(60)]], collections: ["t.items": rows])
    guard case .timeline(let items, _, _, _, _, _) = WidgetInterpreter(design: try design(), data: data, languages: en).draw(.medium) else {
      Issue.record("no timeline")
      return
    }
    #expect(items.count <= WidgetBounds.maxTimelineItems)
    #expect(!items.contains { $0.title == "broken" })
  }

  @Test("a timeline with no axis names is a notice, never a failure")
  func needsAxis() throws {
    let node = try JSONDecoder().decode(WidgetNode.self, from: Data(#"{"kind":"timeline","of":"t.items"}"#.utf8))
    #expect(node == .unsupported("timeline"))
  }
}
