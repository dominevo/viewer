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

private func event(_ title: String, day: Int) -> CalendarEventItem {
  let start = utc().date(from: DateComponents(year: 2026, month: 5, day: day, hour: 9))!
  return CalendarEventItem(
    id: "\(title)-\(day)", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false,
    colorHex: "#336699")
}

private func month(weekNumbers: Bool = true, events: [CalendarEventItem] = []) -> WidgetDraw {
  let calendar = utc()
  let options = WidgetCalendarOptions(view: .month, weekNumbers: weekNumbers)
  let design = WidgetCalendarPresets.design(id: "cal", options: options)
  let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let snapshot = CalendarSnapshot.make(
    config: CalendarWidgetConfig(view: .month), size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load,
    phone: [], phoneRead: false)
  let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(.large)
}

/// Every node, slots kept (the shared helpers look through them).
private func nodes(_ draw: WidgetDraw) -> [WidgetDraw] {
  switch draw {
  case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return [draw] + children.flatMap(nodes)
  case .slot(_, let child), .button(_, let child): return [draw] + nodes(child)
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

/// The day cells of a week row (its last child is the list of days; a week-number slot may lead).
private func daysOf(_ row: WidgetDraw) -> [WidgetDraw] { children(row).last.map(children) ?? [] }

private func slot(_ draw: WidgetDraw) -> (DrawSlot, String)? {
  if case .slot(let slot, .text(let value, _, _, _, _, _)) = draw { return (slot, value) }
  return nil
}

@Suite("Calendar month layout")
struct WidgetCalendarMonthLayoutTests {
  @Test("the weekday header is one slot per day column, each taking its share of the row and centred")
  func headerCellPerColumn() throws {
    let (head, _, rows) = parts(month())
    let cells = children(head).last.map(children) ?? []
    #expect(cells.count == 7)
    let slots = cells.compactMap(slot)
    #expect(slots.count == 7, "a header letter that is not in a slot is bunched at the left")
    #expect(slots.allSatisfy { $0.0.grow && $0.0.align == .center })
    #expect(slots.map(\.1) == ["M", "T", "W", "T", "F", "S", "S"])
    // The same number of columns under it.
    #expect(rows.first.map(daysOf)?.count == 7)
  }

  @Test("the weeks share the height of the widget: root, week list, every week and every day cell stretch")
  func gridFillsHeight() throws {
    let draw = month()
    #expect(box(draw)?.stretch == true && box(draw)?.grow == true, "the root must take the whole widget, or the content is centred in empty bands")
    let (_, weeks, rows) = parts(draw)
    #expect(box(weeks)?.stretch == true)
    #expect(rows.count == 5, "May 2026 spans five weeks, and five rows share the height")
    for row in rows {
      #expect(box(row)?.stretch == true)
      #expect(daysOf(row).count == 7)
      for day in daysOf(row) { #expect(box(day)?.stretch == true && box(day)?.grow == true) }
    }
  }

  @Test("a week-number column leads each week with the ISO 8601 number, and the header reserves the same width")
  func weekNumberColumn() throws {
    let (head, _, rows) = parts(month())
    let numbers = try rows.map { row -> String in
      let first = try #require(children(row).first.flatMap(children)?.first.flatMap(slot))
      #expect(first.0.width == 2 && first.0.align == .end)
      return first.1
    }
    // 28 May 2026 is in ISO week 22; the grid runs from the week of 27 April (18) to the week of 25 May (22).
    #expect(numbers == ["18", "19", "20", "21", "22"])
    let spacer = try #require(children(head).first.flatMap(children)?.first.flatMap(slot))
    #expect(spacer.0.width == 2 && spacer.1.isEmpty, "the header must leave the week column empty so the letters stay over the days")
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
    #expect(!nodes(draw).contains { slot($0)?.0.width == 2 && slot($0)?.1.isEmpty == true })
  }

  @Test("one size for every event title, one for every +N, and none of them shrinks")
  func oneTitleSizePerRow() throws {
    let crowded = ["Meeting", "Dentist", "Trip", "Lunch", "Call"].map { event($0, day: 20) }
    let draw = month(events: crowded + [event("Meeting", day: 12), event("Trip", day: 26)])
    let titles = nodes(draw).compactMap { node -> (WidgetSize, WidgetWeight, Bool)? in
      guard case .slot(_, .text(let value, let size, let weight, _, _, let shrink)) = node, !value.isEmpty,
        ["Meeting", "Dentist", "Trip", "Lunch", "Call"].contains(value)
      else { return nil }
      return (size, weight, shrink)
    }
    #expect(titles.count >= 4)
    #expect(titles.allSatisfy { $0.0 == .xxs && $0.1 == .medium && !$0.2 }, "titles must share one size, with an ellipsis and no scaling")
    let overflow = nodes(draw).compactMap { node -> WidgetSize? in
      if case .text(let value, let size, .semibold, _, _, _) = node, value.hasPrefix("+") { return size }
      return nil
    }
    #expect(overflow == [.xxs], "the +N mark is drawn once, at the title size, in a heavier weight")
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
    let (_, _, rows) = parts(month())
    let first = rows.first.map(daysOf) ?? []
    #expect(first.count == 7)
    #expect(box(first[0])?.dim == true && box(first[4])?.dim == false)
  }

  @Test("a two-digit week number always fits its reserved width: at least the widest digit twice, plus slack")
  func weekNumberWidthFits() {
    // 8 pt is the xxs size; the widest digit of the system font is about 0.62 of its size, medium weight a little more.
    let reserved = DrawSlot.reservedPoints(characters: 2, textPoints: 8)
    #expect(reserved >= 2 * 8 * 0.62 + 4, "two digits must not be cut to an ellipsis")
    #expect(DrawSlot.reservedPoints(characters: 3, textPoints: 8) > reserved)
    #expect(DrawSlot.reservedPoints(characters: 0, textPoints: 8) == 0)
  }

  @Test("the month header's previous and next arrows are a size up from the old ones, in a padded tap target")
  func chevronsAreBig() throws {
    let header = try #require(children(month()).first)
    let buttons = nodes(header).compactMap { node -> (WidgetDraw)? in
      if case .button(_, let child) = node, case .stack = child { return child }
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

  @Test("a widget that has a selection keeps its events, and an unpicked source keeps its old meaning")
  func selectionUnaffected() {
    let hubOnly = CalendarWidgetConfig.picked(view: .month, hub: ["c"], phone: [], firstWeekday: .auto)
    #expect(hubOnly.phoneCalendarIds == nil && !hubOnly.selectsNothing)
    let made = snapshot(hubOnly)
    #expect(made.events.map(\.title) == ["Meeting"] && made.banner == .none)
    #expect(snapshot(CalendarWidgetConfig.picked(view: .month, hub: ["other"], phone: nil, firstWeekday: .auto)).events.isEmpty)
  }

  @Test("the options carry the empty pick through the preset document, a hub design never sets it")
  func optionsCarryTheFlag() throws {
    let options = WidgetCalendarOptions(view: .month, hub: [], phone: [], nothingSelected: true)
    let data = try JSONEncoder().encode(options)
    #expect(try JSONDecoder().decode(WidgetCalendarOptions.self, from: data).nothingSelected)
    #expect(!WidgetCalendarOptions().nothingSelected)
  }
}

@Suite("Calendar widget colours")
struct WidgetCalendarColoursTests {
  private func chipFills(_ palette: WidgetCalendarOptions.Palette) -> [DrawInk] {
    let calendar = utc()
    func coloured(_ title: String, hex: String) -> CalendarEventItem {
      let start = calendar.date(from: DateComponents(year: 2026, month: 5, day: 20, hour: 9))!
      return CalendarEventItem(
        id: title, calendarId: title, source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false, colorHex: hex)
    }
    let events = [coloured("Meeting", hex: "#336699"), coloured("Dentist", hex: "#993366")]
    let options = WidgetCalendarOptions(view: .month, palette: palette)
    let design = WidgetCalendarPresets.design(id: "cal", options: options)
    let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar)
    let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
    let snapshot = CalendarSnapshot.make(
      config: CalendarWidgetConfig(view: .month), size: .large, offset: 0, now: now, calendar: calendar, locale: locale, load: load,
      phone: [], phoneRead: false)
    let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
    let draw = WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(.large)
    // A chip is the soft rectangle that carries an event title.
    return nodes(draw).compactMap { node -> DrawInk? in
      guard case .stack(_, _, _, let box, let kids) = node, box.soft, box.shape == .rect, let fill = box.fill else { return nil }
      return kids.contains { nodes($0).contains { slot($0)?.1 == "Meeting" || slot($0)?.1 == "Dentist" } } ? fill : nil
    }
  }

  @Test("the calendars' own colours keep one ink per calendar")
  func calendarColours() {
    let fills = chipFills(.calendar)
    #expect(Set(fills.map { "\($0)" }).count == 2)
    #expect(fills.contains(.hex("#336699")) && fills.contains(.hex("#993366")))
  }

  @Test("the single colour inks every chip alike, from the palette and not from an event")
  func singleColour() {
    let fills = chipFills(.mono)
    #expect(fills.count == 2)
    #expect(Set(fills.map { "\($0)" }).count == 1)
    #expect(!fills.contains { if case .hex = $0 { return true } else { return false } })
  }
}
