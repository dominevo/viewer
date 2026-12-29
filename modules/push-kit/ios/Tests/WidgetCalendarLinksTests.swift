import Foundation
import Testing

@testable import PushKitCore

// What a tap on a calendar's day cell or event row opens, and what dims while an arrow's intent runs. The presets carry the
// target as data on the item (`linkBind`) and the one SwiftUI host wraps the node in a Link; this asserts the resolved draw
// tree, which is exactly what the host paints.

private let en = ["en"]
private let locale = Locale(identifier: "en_US")

private func calendar(_ zone: String = "Europe/Rome") -> Calendar {
  var base = Calendar(identifier: .gregorian)
  base.timeZone = TimeZone(identifier: zone)!
  return CalendarPeriods.calendar(base: base, firstWeekday: .monday, locale: locale)
}

private func date(_ y: Int, _ m: Int, _ d: Int, _ h: Int = 9, zone: String = "Europe/Rome") -> Date {
  calendar(zone).date(from: DateComponents(year: y, month: m, day: d, hour: h))!
}

private func item(
  _ id: String, _ start: Date, allDay: Bool = false, source: CalendarSource = .hub, zone: String = "Europe/Rome"
) -> CalendarEventItem {
  CalendarEventItem(
    id: id, calendarId: source == .hub ? "c1" : "p1", source: source, title: id, start: start,
    end: start.addingTimeInterval(3600), allDay: allDay, colorHex: "#336699")
}

private func drawn(
  _ view: CalendarViewKind, _ sized: WidgetSizeClass? = nil, events: [CalendarEventItem] = [], now: Date = date(2026, 12, 19, 11),
  zone: String = "Europe/Rome", saved: WidgetDesign? = nil
) -> WidgetDraw {
  // The size that can hold the view (a large widget has no agenda or day view).
  let size: WidgetSizeClass = sized ?? (view == .agenda || view == .day ? .medium : .large)
  let calendar = calendar(zone)
  let options = WidgetCalendarOptions(view: view)
  let design = saved ?? WidgetCalendarPresets.design(id: "cal", options: options)
  let kind = DesignKindFixture.size(size)
  let period = CalendarPeriods.period(kind: kind.effective(view), now: now, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let snapshot = CalendarSnapshot.make(
    config: CalendarFixture.picking(view), size: kind, offset: 0, now: now, calendar: calendar, locale: locale, load: load,
    phone: [], phoneRead: false)
  let data = WidgetData().with(calendar: "cal", snapshot: snapshot, options: options, now: now, calendar: calendar, locale: locale, languages: en)
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(size)
}

private enum DesignKindFixture {
  static func size(_ size: WidgetSizeClass) -> CalendarSize {
    switch size {
    case .large, .l: return .large
    case .medium, .m: return .medium
    default: return .small
    }
  }
}

/// A node with the boxes above it (root first), for "is this inside a link".
private struct Visit {
  let draw: WidgetDraw
  let ancestors: [DrawBox]
}

private func visit(_ draw: WidgetDraw, _ above: [DrawBox] = []) -> [Visit] {
  var out = [Visit(draw: draw, ancestors: above)]
  switch draw {
  case .stack(_, _, _, let box, let children), .grid(_, _, let box, let children):
    out += children.flatMap { visit($0, above + [box]) }
  case .slot(_, let child), .button(_, _, let child): out += visit(child, above)
  // A column is a link of its own: what stands in its head has that link above it.
  case .spans(let spans):
    out += spans.cells.flatMap { cell -> [Visit] in
      var column = DrawBox()
      column.link = cell.link
      return [Visit(draw: .stack(axis: .column, space: .none, align: .start, box: column, children: []), ancestors: above)]
        + visit(cell.head, above + [column])
    }
  default: break
  }
  return out
}

private func box(_ draw: WidgetDraw) -> DrawBox? {
  switch draw {
  case .stack(_, _, _, let box, _), .grid(_, _, let box, _): return box
  default: return nil
  }
}

private func links(_ draw: WidgetDraw) -> [String] { visit(draw).compactMap { box($0.draw)?.link } }

@Suite("Calendar links")
struct WidgetCalendarLinksTests {
  @Test("every day cell of the month grid opens its own day, the days of the neighbouring months included")
  func monthDayCells() {
    let calendar = calendar()
    let period = CalendarPeriods.period(kind: .month, now: date(2026, 12, 19), offset: 0, calendar: calendar)
    let expected = period.days.map { WidgetDeepLink.dayTarget($0, calendar: calendar) }
    let found = links(drawn(.month))
    #expect(found == expected)
    #expect(found.first == "day:2026-11-30")
    #expect(found.contains("day:2026-12-19"))
  }

  @Test("the day is the widget calendar's, not UTC's: a zone ahead of UTC lands on its own date")
  func monthUsesTheWidgetTimeZone() {
    // 22:30 UTC on the 19th is already the 20th at Auckland.
    let now = Date(timeIntervalSince1970: 1_797_719_400)
    let found = links(drawn(.month, now: now, zone: "Pacific/Auckland"))
    #expect(found.contains("day:2026-12-20"))
    #expect(!found.contains("day:2026-12-19") || found.contains("day:2026-12-20"))
    let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: calendar("Pacific/Auckland"))
    #expect(found == period.days.map { WidgetDeepLink.dayTarget($0, calendar: calendar("Pacific/Auckland")) })
  }

  @Test("an agenda row opens its hub event, and its day when the event is the phone's")
  func agendaRows() {
    let events = [
      item("Meeting", date(2026, 12, 19, 14)),
      item("Dentist", date(2026, 12, 21, 10), source: .phone),
    ]
    let found = links(drawn(.agenda, events: events))
    #expect(found.contains("event:Meeting"))
    #expect(found.contains("day:2026-12-21"))
    #expect(!found.contains("event:Dentist"))
  }

  @Test("a week: the day's head opens the day, a chip opens its event, and the two never nest")
  func weekCells() {
    let events = [item("Work", date(2026, 12, 17, 9)), item("Family", date(2026, 12, 18, 9), source: .phone)]
    let draw = drawn(.week, events: events)
    let found = links(draw)
    #expect(found.contains("day:2026-12-17"))
    #expect(found.contains("event:Work"))
    #expect(found.contains("day:2026-12-18"))
    #expect(!found.contains("event:Family"))
    #expect(found.filter { $0.hasPrefix("day:") }.count >= 7)
  }

  @Test("a day view's all-day rows open their event")
  func dayAllDayRows() {
    let found = links(drawn(.day, events: [item("Family", date(2026, 12, 19, 0), allDay: true)]))
    #expect(found.contains("event:Family"))
  }

  @Test("the arrows and Today are never inside a link, and no link sits inside another")
  func buttonsAndNesting() {
    for view in [CalendarViewKind.agenda, .week, .day, .month] {
      let events = [item("Meeting", date(2026, 12, 19, 14)), item("Work", date(2026, 12, 18, 9), allDay: true)]
      let all = visit(drawn(view, events: events))
      let buttons = all.filter { if case .button = $0.draw { return true } else { return false } }
      #expect(buttons.count == 3, "\(view) keeps previous, today and next")
      for found in buttons { #expect(found.ancestors.allSatisfy { $0.link == nil }, "\(view) button under a link") }
      for found in all where box(found.draw)?.link != nil {
        #expect(found.ancestors.allSatisfy { $0.link == nil }, "\(view) nests a link")
      }
    }
  }

  @Test("a saved design without the new field decodes, draws and links nothing")
  func oldDesignHasNoLink() throws {
    let json = """
      {"version":2,"place":"home","id":"old","name":"Old","families":["medium"],
       "sources":[{"key":"cal","kind":"calendar","calendar":{"view":"agenda"}}],"tap":"open-app",
       "sizes":{"medium":{"kind":"column","children":[
         {"kind":"list","of":"cal.rows","axis":"column","limit":4,
          "item":{"kind":"row","children":[{"kind":"text","bind":"$.title"}]}}]}}}
      """
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
    let draw = drawn(.agenda, events: [item("Meeting", date(2026, 12, 19, 14))], saved: design)
    #expect(links(draw).isEmpty)
    #expect(visit(draw).allSatisfy { box($0.draw)?.dimWhileBusy != true })
    let texts = visit(draw).compactMap { found -> String? in
      if case .text(let value, _, _, _, _, _, _) = found.draw { return value }
      return nil
    }
    #expect(texts.contains("Meeting"))
  }

  @Test("a link rides only on a size that can have one")
  func linksOnlyWhereTheSizeAllowsThem() {
    #expect(WidgetDeepLink.regionLinksAllowed(.medium))
    #expect(WidgetDeepLink.regionLinksAllowed(.large))
    #expect(!WidgetDeepLink.regionLinksAllowed(.small))
    #expect(!WidgetDeepLink.regionLinksAllowed(.accessoryRectangular))
    #expect(!WidgetDeepLink.regionLinksAllowed(.accessoryCircular))
    #expect(!WidgetDeepLink.regionLinksAllowed(.accessoryInline))
  }
}

@Suite("Calendar pending look")
struct WidgetCalendarPendingTests {
  @Test("the events and the grid dim while an arrow's intent runs; the header does not")
  func contentRegionsDim() {
    for view in [CalendarViewKind.agenda, .week, .day, .month] {
      let draw = visit(drawn(view, events: [item("Meeting", date(2026, 12, 19, 14))]))
      #expect(draw.contains { box($0.draw)?.dimWhileBusy == true }, "\(view) marks its content")
      guard case .stack(_, _, _, _, let kids) = drawn(view) else { Issue.record("no root"); continue }
      #expect(visit(kids[0]).allSatisfy { box($0.draw)?.dimWhileBusy != true }, "\(view) header must not dim as content")
    }
  }

  @Test("invalidatable content applies only to a design with no device button, which it would dim with the calendar")
  func guardsTheDeviceButtons() throws {
    let calendar = WidgetCalendarPresets.design(id: "cal", options: WidgetCalendarOptions(view: .month))
    #expect(WidgetPendingLook.calendarContentMayDim(calendar))
    let mixed = """
      {"version":2,"place":"home","id":"mix","name":"Mix","families":["large"],
       "sources":[{"key":"cal","kind":"calendar","calendar":{"view":"agenda"}}],"tap":"open-app",
       "sizes":{"large":{"kind":"column","children":[
         {"kind":"button","action":"device.run","bind":"$.cmd","child":{"kind":"text","text":"Run"}}]}}}
      """
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(mixed.utf8))
    #expect(!WidgetPendingLook.calendarContentMayDim(design))
  }
}
