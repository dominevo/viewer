import Foundation
import Testing

@testable import PushKitCore

// The month grid's layout (planning#1399, #1364): what the host is told to lay out, asserted on the resolved draw tree.
// The host paints exactly these boxes and slots, so "the letters are one per column", "the weeks fill the height", "a
// week-number column leads each row" and "one size per row" are properties of this tree, not of a screenshot.

private let en = ["en"]
private let locale = Locale(identifier: "en_US")

private func utc(firstWeekday: Int = 2) -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = firstWeekday
  return calendar
}

/// A Thursday, 28 May 2026, half past eleven in the morning UTC.
private let now = Date(timeIntervalSince1970: 1_779_967_800)

/// An all-day event from one date of May 2026 to another (day 32 is 1 June).
private func run(_ title: String, _ first: Int, _ last: Int, color: String = "#336699") -> CalendarEventItem {
  func midnight(_ day: Int) -> Date { utc().date(from: DateComponents(year: 2026, month: 5, day: day))! }
  return CalendarEventItem(
    id: title, calendarId: "c", source: .hub, title: title, start: midnight(first), end: midnight(last + 1), allDay: true, colorHex: color)
}

private func event(_ title: String, day: Int) -> CalendarEventItem {
  let start = utc().date(from: DateComponents(year: 2026, month: 5, day: day, hour: 9))!
  return CalendarEventItem(
    id: "\(title)-\(day)", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false,
    colorHex: "#336699")
}

private func month(
  weekNumbers: Bool = true, events: [CalendarEventItem] = [], weather: WeatherForecast? = nil, now: Date = now, read: CalendarHubRead? = nil
) -> WidgetDraw {
  let calendar = utc()
  let options = WidgetCalendarOptions(view: .month, weekNumbers: weekNumbers)
  let design = WidgetCalendarPresets.design(id: "cal", options: options)
  let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: read ?? .answered(events, truncated: false)], cached: [:], paired: true)
  let snapshot = CalendarSnapshot.make(
    config: CalendarFixture.picking(.month), size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load,
    phone: [], phoneRead: false)
  let data = WidgetData().with(
    calendar: "cal", snapshot: snapshot, options: options, weather: weather, now: now, calendar: calendar, locale: locale, languages: en)
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(.large)
}

/// Every node, slots kept (the shared helpers look through them).
private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
  case .slot(_, let child), .button(_, _, let child): return [draw] + nodes(child)
  case .spans(let spans): return [draw] + spans.cells.flatMap { nodes($0.head) }
  default: return [draw]
  }
}

private func children(_ draw: WidgetDraw) -> [WidgetDraw] {
  if case .stack(_, _, _, _, let kids) = draw { return kids }
  return []
}

/// The three parts of a month under the header: weekday row, the weeks column, and the weeks inside it.
private func parts(_ draw: WidgetDraw) -> (head: WidgetDraw, weeks: WidgetDraw, rows: [WidgetDraw]) {
  let kids = children(draw)
  return (kids[1], kids[2], children(kids[2]))
}

private func box(_ draw: WidgetDraw) -> DrawBox? {
  if case .stack(_, _, _, let box, _) = draw { return box }
  return nil
}

/// The bars and cells of a week row (its last child; a week-number slot may lead).
private func spansOf(_ row: WidgetDraw) -> DrawSpans? {
  if case .spans(let spans)? = children(row).last { return spans }
  return nil
}

private func weeks(_ draw: WidgetDraw) -> [DrawSpans] { parts(draw).rows.compactMap(spansOf) }

private func slot(_ draw: WidgetDraw) -> (DrawSlot, String)? {
  if case .slot(let slot, .text(let value, _, _, _, _, _, _)) = draw { return (slot, value) }
  return nil
}

@Suite("Calendar month layout")
struct WidgetCalendarMonthLayoutTests {
  @Test("the weekday header is one cell per day column, its letter over the day numbers")
  func headerCellPerColumn() throws {
    let (head, _, _) = parts(month())
    let cells = children(head).last.map(children) ?? []
    #expect(cells.count == 7)
    #expect(cells.allSatisfy { box($0)?.grow == true }, "a letter that does not take its share of the row is bunched at the left")
    let slots = cells.compactMap { children($0).first.flatMap(slot) }
    #expect(slots.map(\.1) == ["M", "T", "W", "T", "F", "S", "S"])
    #expect(slots.allSatisfy { $0.0.align == .center && $0.0.width == 3 })
    // The same number of columns under it.
    #expect(weeks(month()).allSatisfy { $0.cells.count == 7 })
  }

  @Test("the weeks share the height of the widget: root, week list, and every week stretch")
  func gridFillsHeight() throws {
    let draw = month()
    #expect(box(draw)?.stretch == true && box(draw)?.grow == true, "the root must take the whole widget, or the content is centred in empty bands")
    let (_, weeks, rows) = parts(draw)
    #expect(box(weeks)?.stretch == true)
    #expect(rows.count == 5, "May 2026 spans five weeks, and five rows share the height")
    for row in rows {
      #expect(box(row)?.stretch == true)
      #expect(spansOf(row)?.cells.count == 7)
    }
  }

  @Test("a week-number column leads each week with the ISO 8601 number, and the header reserves the same width")
  func weekNumberColumn() throws {
    let (head, _, rows) = parts(month())
    let numbers = try rows.map { row -> String in
      let first = try #require(children(row).first.flatMap(children)?.first.flatMap(slot))
      #expect(first.0.width == 3 && first.0.align == .start)
      return first.1
    }
    // 28 May 2026 is in ISO week 22; the grid runs from the week of 27 April (18) to the week of 25 May (22).
    #expect(numbers == ["18", "19", "20", "21", "22"])
    let spacer = try #require(children(head).first.flatMap(children)?.first.flatMap(slot))
    #expect(spacer.0.width == 3 && spacer.1.isEmpty, "the header must leave the week column empty so the letters stay over the days")
  }

  @Test("the week number stands at the top of its week, on the line of the day numbers")
  func weekNumberOnTop() throws {
    let (_, _, rows) = parts(month())
    for row in rows {
      guard case .stack(_, _, let align, _, _) = row, let cell = children(row).first, let look = box(cell) else {
        Issue.record("the week row has no number cell")
        return
      }
      #expect(align == .start && !look.stretch, "a stretched cell would centre the number in the week")
    }
  }

  @Test("a Sunday-first row belongs to the ISO week of its Thursday")
  func sundayRowIsoWeek() {
    var iso = Calendar(identifier: .iso8601)
    iso.timeZone = TimeZone(identifier: "UTC")!
    let sunday = utc(firstWeekday: 1).date(from: DateComponents(year: 2026, month: 5, day: 3))!
    let days = (0..<7).map { utc().date(byAdding: .day, value: $0, to: sunday)! }
    // Sunday 3 May is the last day of ISO week 18; the row's Thursday (7 May) is in week 19.
    #expect(WidgetCalendarSource.isoWeek(of: days, from: 0, calendar: iso) == "19")
  }

  @Test("the week-number option off leaves no column in the grid or the header")
  func weekNumbersOff() throws {
    let draw = month(weekNumbers: false)
    let (head, _, rows) = parts(draw)
    #expect(children(head).count == 1)
    #expect(rows.allSatisfy { children($0).count == 1 })
    #expect(!nodes(draw).contains { slot($0)?.0.width == 3 && slot($0)?.1.isEmpty == true })
  }

  @Test("events of one day are one-cell bars in the calendar's colour, all-day first, then by time")
  func dayBars() throws {
    let draw = month(events: [event("Dentist", day: 20), run("Paper", 20, 20, color: "#2e9e6b"), event("Trip", day: 26)])
    let bars = weeks(draw).map { $0.bars.map(\.title) }
    #expect(bars == [[], [], [], ["Paper", "Dentist"], ["Trip"]])
    let paper = try #require(weeks(draw)[3].bars.first)
    #expect(paper == DrawSpanBar(title: "Paper", ink: .hex("#2e9e6b"), from: 2, to: 2, opens: true, closes: true))
  }

  @Test("an event of several days is one bar per week, before the events of one day, open where it goes on")
  func longBars() {
    // Tuesday 12 to Monday 25 May: three weeks.
    let rows = weeks(month(events: [event("Work", day: 12), run("Paper", 13, 13), run("Holiday", 12, 25)]))
    func holiday(_ index: Int) -> DrawSpanBar? { rows[index].bars.first { $0.title == "Holiday" } }
    #expect(rows.map { $0.bars.filter { $0.title == "Holiday" }.count } == [0, 0, 1, 1, 1])
    #expect(rows[2].bars.first?.title == "Holiday")
    #expect(holiday(2).map { [$0.from, $0.to] } == [1, 6] && holiday(2)?.opens == true && holiday(2)?.closes == false)
    #expect(holiday(3).map { [$0.from, $0.to] } == [0, 6] && holiday(3)?.opens == false && holiday(3)?.closes == false)
    #expect(holiday(4).map { [$0.from, $0.to] } == [0, 0] && holiday(4)?.opens == false && holiday(4)?.closes == true)
  }

  @Test("an event that began before the grid and one that ends after it are open at those ends")
  func beyondTheGrid() {
    let rows = weeks(month(events: [run("Course", -9, 2), run("Trip", 30, 40)]))
    #expect(rows.first?.bars.first?.opens == false && rows.first?.bars.first?.closes == true)
    #expect(rows.last?.bars.first?.opens == true && rows.last?.bars.first?.closes == false)
  }

  @Test("a forecast puts one icon beside each day of the month that has one, and nowhere else")
  func skyIcons() {
    let days: [WeatherFixture.Day] = [("2026-05-28", "clear", 24, 12), ("2026-05-29", "rain", 19, 11), ("2026-05-31", "unknown", 20, 10), ("2026-06-01", "clear", 25, 13)]
    let draw = month(weather: WeatherFixture.forecast(days: days))
    let icons = weeks(draw).map { row in
      row.cells.map { cell in nodes(cell.head).compactMap { node -> String? in if case .icon(let key, _, .sky) = node { return key }; return nil }.first }
    }
    #expect(icons.dropLast().allSatisfy { $0.allSatisfy { $0 == nil } })
    // Thursday and Friday; an unknown sky has no icon, and 1 June is not of this month (nor in this grid).
    #expect(icons.last == [nil, nil, nil, "sun", "cloud-rain", nil, nil])
    #expect(nodes(month()).allSatisfy { if case .icon(_, _, .sky) = $0 { return false } else { return true } })
  }

  @Test("an old forecast is still drawn, and the line at the foot says when it was read")
  func oldForecast() {
    func foot(_ draw: WidgetDraw) -> String? {
      if case .text(let value, _, _, _, _, _, _)? = children(draw).last.map(children)?.first { return value }
      return nil
    }
    let day: [WeatherFixture.Day] = [("2026-05-29", "rain", 19, 11)]
    // The fixture is read in December: seen from May it is not old, seen a day later it is.
    let current = month(weather: WeatherFixture.forecast(days: day))
    #expect(foot(current) == nil && children(current).count == 3, "an empty line takes the height of a third row of events")
    let later = WeatherFixture.now.addingTimeInterval(7 * 3600)
    let draw = month(weather: WeatherFixture.forecast(), now: later)
    #expect(foot(draw)?.hasPrefix("Weather updated at") == true)
    #expect(nodes(draw).contains { if case .icon(_, _, .sky) = $0 { return true } else { return false } })
  }

  @Test("a week of fifty-six events counts every one it does not draw, up to its last day")
  func busyWeek() throws {
    // The week of Monday 4 May: eight events a day, the Sunday's ordered last.
    let week = try #require(weeks(month(events: (4...10).flatMap { day in (0..<8).map { event("E\($0)", day: day) } })).dropFirst().first)
    let packed = week.packed(height: 57)
    for column in 0..<7 {
      let drawn = packed.bars.filter { $0.bar.from <= column && column <= $0.bar.to }.count
      #expect(drawn == 2 && packed.more[column] == 6, "column \(column)")
    }
    // What is drawn stays bounded however many there are.
    #expect(packed.bars.count <= packed.lanes * 7)
  }

  @Test("a month nobody could read says so at its foot, and an empty one says nothing")
  func unreadMonth() {
    let unread = CalendarText.unread(preferredLanguages: en)
    func foot(_ draw: WidgetDraw) -> String? {
      guard children(draw).count == 4, case .text(let value, _, _, _, _, _, _)? = children(draw).last.map(children)?.first else { return nil }
      return value
    }
    #expect(foot(month(read: .unanswered)) == unread)
    #expect(foot(month()) == nil)
    // The events' own word comes before the age of the forecast.
    let later = WeatherFixture.now.addingTimeInterval(7 * 3600)
    #expect(foot(month(weather: WeatherFixture.forecast(), now: later, read: .unanswered)) == unread)
  }

  @Test("the week grid says it too; the list says it in its own place, never twice", arguments: [CalendarViewKind.week, .month, .agenda])
  func unreadBanner(_ view: CalendarViewKind) {
    let load = CalendarLoad(calendars: [], reads: [:], cached: [:], paired: true)
    let snapshot = CalendarSnapshot.make(
      config: CalendarFixture.picking(view), size: view == .agenda ? .small : .large, offset: 0, now: now, calendar: utc(), locale: locale, load: load, phone: [], phoneRead: false)
    let record = WidgetCalendarSource.data(
      key: "cal", snapshot: snapshot, options: WidgetCalendarOptions(view: view), now: now, calendar: utc(), locale: locale, languages: en).records["cal"]
    let unread = CalendarText.unread(preferredLanguages: en)
    #expect(record?["banner"] == .text(view == .agenda ? "" : unread))
    #expect(record?["hasBanner"] == .flag(view != .agenda))
    #expect(record?["emptyText"] == .text(unread))
  }

  @Test("a day says its date, its sky and its events; the bars are not said again")
  func spoken() {
    let draw = month(events: [run("Paper", 28, 28), event("Dentist", day: 28)], weather: WeatherFixture.forecast(days: [("2026-05-28", "clear", 24, 12)]))
    #expect(weeks(draw).last?.cells[3].spoken == "Thursday, May 28, Clear, Paper, Dentist")
    #expect(weeks(draw).last?.cells[4].spoken == "Friday, May 29")
  }

  @Test("today is one filled circle; the other days draw no fill")
  func todayCircle() {
    let draw = month()
    let circles = nodes(draw).compactMap { box($0) }.filter { $0.shape == .circle }
    #expect(circles.count == 35, "one circle box per day of the five weeks")
    #expect(circles.filter { $0.fill != nil }.map(\.fill) == [.role(.primary)])
  }

  @Test("a day outside the month is dimmed, a day inside is not")
  func outOfMonthDimmed() throws {
    let first = weeks(month()).first?.cells ?? []
    #expect(first.count == 7)
    #expect(box(first[0].head)?.dim == true && box(first[4].head)?.dim == false)
  }

  @Test("a two-digit week number always fits its reserved width: at least the widest digit twice, plus slack")
  func weekNumberWidthFits() {
    // 8 pt is the xxs size; the widest digit of the system font is about 0.62 of its size, medium weight a little more.
    // The week-number column asks for three characters (the slot rule is 0.66 of the size each); the day numbers keep two.
    let reserved = DrawSlot.reservedPoints(characters: 3, textPoints: 8)
    #expect(reserved >= 2 * 8 * 0.62 + 4, "two digits must not be cut to an ellipsis")
    #expect(DrawSlot.reservedPoints(characters: 2, textPoints: 10) == 2 * 10 * 0.66, "day numbers are as wide as before")
    #expect(DrawSlot.reservedPoints(characters: 0, textPoints: 8) == 0)
  }

  @Test("the month header's previous and next arrows are a size up from the old ones, in a padded tap target")
  func chevronsAreBig() throws {
    let header = try #require(children(month()).first)
    let buttons = nodes(header).compactMap { node -> (WidgetDraw)? in
      if case .button(_, _, let child) = node, case .stack = child { return child }
      return nil
    }
    var icons: [(String, WidgetSize)] = []
    for child in buttons {
      for inner in nodes(child) { if case .icon(let key, let size, _) = inner { icons.append((key, size)) } }
      if case .stack(_, _, _, let box, _) = child, nodes(child).contains(where: { if case .icon = $0 { return true } else { return false } }) {
        #expect(box.pad != .none, "an arrow without padding is a tap target the size of its glyph")
      }
    }
    #expect(icons.map(\.0).sorted() == ["chevron-left", "chevron-right"])
    #expect(icons.allSatisfy { $0.1 == .m }, "xs (14 pt) read as too small next to the Today pill")
  }

  @Test("text slots survive being written back")
  func slotsRoundTrip() throws {
    let json = WidgetCalendarPresets.document(id: "cal", options: WidgetCalendarOptions(view: .month))
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
    let data = try JSONEncoder().encode(design)
    let again = try JSONDecoder.widget().decode(WidgetDesign.self, from: data)
    #expect(again == design)
  }
}

@Suite("Calendar widget selection")
struct WidgetCalendarSelectionTests {
  private func snapshot(_ config: CalendarWidgetConfig) -> CalendarSnapshot {
    let calendar = utc()
    let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
    let events = [event("Meeting", day: 20)]
    let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
    return CalendarSnapshot.make(
      config: config, size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load, phone: [], phoneRead: false)
  }

  @Test("no calendar picked anywhere shows no event and asks to choose, in both languages")
  func nothingPickedShowsNothing() {
    for (hub, phone) in [(nil, nil), ([], []), (nil, []), ([], nil)] as [([String]?, [String]?)] {
      let config = CalendarWidgetConfig.picked(view: .month, hub: hub, phone: phone, firstWeekday: .auto)
      let made = snapshot(config)
      #expect(made.events.isEmpty)
      #expect(made.banner == .chooseCalendars)
    }
    #expect(CalendarText.chooseCalendars(preferredLanguages: ["en"]) == "Choose calendars in the widget settings")
    #expect(CalendarText.chooseCalendars(preferredLanguages: ["it-IT"]) == "Scegli i calendari nelle impostazioni del widget")
  }

  @Test("a pick in one source leaves the other source empty, and the phone is never read (planning#1415)")
  func hubOnlyPickReadsNoPhone() {
    for config in [
      CalendarWidgetConfig.picked(view: .month, hub: ["c"], phone: [], firstWeekday: .auto),
      CalendarWidgetConfig.options(WidgetCalendarOptions(view: .month, hub: ["c"], phone: nil)),
    ] {
      #expect(config.phoneCalendarIds == [])
      var reads = 0
      let events = config.phoneEvents(phoneRead: true) { _ in reads += 1; return [event("Family", day: 20)] }
      #expect(reads == 0 && events.isEmpty)
    }
    let phoneOnly = CalendarWidgetConfig.options(WidgetCalendarOptions(view: .month, hub: [], phone: ["p"]))
    #expect(phoneOnly.hubCalendarIds == [])
    var ids: [String]?
    _ = phoneOnly.phoneEvents(phoneRead: true) { ids = $0; return [] }
    #expect(ids == ["p"])
  }

  private func drawn(config: CalendarWidgetConfig, hub: [CalendarEventItem], phone: [CalendarEventItem], hidden: [String] = []) -> [CalendarEventItem] {
    let calendar = utc()
    let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
    let infos = hidden.map { CalendarInfo(id: $0, name: "Waste", colorHex: "#336699", source: .hub, visible: false) }
    let load = CalendarLoad(calendars: infos, reads: [period.rangeKey: .answered(hub, truncated: false)], cached: [:], paired: true)
    return CalendarSnapshot.make(
      config: config, size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load, phone: phone, phoneRead: true
    ).events
  }

  private func phoneCopy(of hub: CalendarEventItem) -> CalendarEventItem {
    CalendarEventItem(
      id: "phone-\(hub.id)", calendarId: "phone-family", source: .phone, title: hub.title, start: hub.start, end: hub.end,
      allDay: hub.allDay, colorHex: "#aa0000")
  }

  @Test("a hub event and its phone copy draw once, the hub one; a copy of an event that is not drawn survives")
  func copyGuardJudgesWhatIsDrawn() {
    let hubEvent = event("Family", day: 20)
    let copy = phoneCopy(of: hubEvent)
    let both = CalendarWidgetConfig(view: .month, hubCalendarIds: ["c"], phoneCalendarIds: ["phone-family"])
    #expect(drawn(config: both, hub: [hubEvent], phone: [copy]).map(\.source) == [.hub])
    // The hub calendar is not picked: its event is filtered out and must not take the picked phone copy with it.
    let phoneOnly = CalendarWidgetConfig(view: .month, hubCalendarIds: [], phoneCalendarIds: ["phone-family"])
    #expect(drawn(config: phoneOnly, hub: [hubEvent], phone: [copy]).map(\.source) == [.phone])
    // The hub calendar is picked but hidden by the hub.
    #expect(drawn(config: both, hub: [hubEvent], phone: [copy], hidden: ["c"]).map(\.source) == [.phone])
  }

  @Test("a design with nothing picked reads no hub and no phone calendar and asks to choose, never all")
  func designNothingPickedReadsNothing() {
    for options in [
      WidgetCalendarOptions(view: .month), WidgetCalendarOptions(view: .month, hub: [], phone: []),
      WidgetCalendarOptions(view: .month, hub: nil, phone: []),
    ] {
      let config = CalendarWidgetConfig.options(options)
      #expect(config.selectsNothing)
      var reads = 0
      #expect(config.phoneEvents(phoneRead: true) { _ in reads += 1; return [event("Family", day: 20)] }.isEmpty && reads == 0)
      let made = snapshot(config)
      #expect(made.events.isEmpty && made.banner == .chooseCalendars)
    }
    // The same through the preset document a placed widget decodes: no pick in the document is no pick.
    let design = WidgetCalendarPresets.design(id: "cal", options: WidgetCalendarOptions(view: .month))
    #expect(design.sources.first?.calendar.map(CalendarWidgetConfig.options)?.selectsNothing == true)
  }

  @Test("a design with a hub pick reads that calendar only and never the phone")
  func designHubPickReadsOnlyIt() {
    let design = WidgetCalendarPresets.design(id: "cal", options: WidgetCalendarOptions(view: .month, hub: ["c"]))
    let config = design.sources.first?.calendar.map(CalendarWidgetConfig.options)
    #expect(config?.hubCalendarIds == ["c"] && config?.phoneCalendarIds == [])
  }

  @Test("a widget that has a selection keeps its events")
  func selectionUnaffected() {
    let hubOnly = CalendarWidgetConfig.picked(view: .month, hub: ["c"], phone: [], firstWeekday: .auto)
    #expect(hubOnly.phoneCalendarIds == [] && !hubOnly.selectsNothing)
    let made = snapshot(hubOnly)
    #expect(made.events.map(\.title) == ["Meeting"] && made.banner == .none)
    #expect(snapshot(CalendarWidgetConfig.picked(view: .month, hub: ["other"], phone: nil, firstWeekday: .auto)).events.isEmpty)
  }
}
