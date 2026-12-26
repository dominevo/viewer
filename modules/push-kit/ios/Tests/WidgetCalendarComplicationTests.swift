import Foundation
import Testing

@testable import PushKitCore

// The watch calendar complications (planning#1386) are presets of the widget engine: what is asserted is what the
// interpreter draws from a real calendar snapshot, in each watch family.

private let en = ["en"]
private let locale = Locale(identifier: "en_GB")

private func utc() -> Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  return calendar
}

/// A Thursday in 2026, half past eleven in the morning UTC.
let complicationNow = utc().startOfDay(for: Date(timeIntervalSince1970: 1_780_000_000)).addingTimeInterval(11.5 * 3600)

func complicationEvent(
  _ id: String, _ title: String, hour: Double, hours: Double = 1, days: Int = 0, allDay: Bool = false, color: String = "#336699"
) -> CalendarEventItem {
  let day = utc().date(byAdding: .day, value: days, to: utc().startOfDay(for: complicationNow))!
  let start = day.addingTimeInterval(hour * 3600)
  return CalendarEventItem(
    id: id, calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(hours * 3600), allDay: allDay,
    colorHex: color)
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

func complicationWords(_ draw: WidgetDraw) -> [String] {
  flat(draw).compactMap { if case .text(let value, _, _, _, _, _, _) = $0 { return value } else { return nil } }
}

func complicationInks(_ draw: WidgetDraw) -> [DrawInk] {
  flat(draw).compactMap { if case .swatch(let ink, _) = $0 { return ink } else { return nil } }
}

/// What the complication draws for `kind` in `family`, from the hub's answer (or, with `answered` nil, from the cache).
func complicationDraw(
  _ kind: WidgetCalendarComplications.Kind, _ family: WidgetSizeClass, events: [CalendarEventItem], now: Date = complicationNow,
  answered: Bool = true, hub: [String]? = ["c"]
) -> WidgetDraw {
  let calendar = utc()
  let options = WidgetCalendarOptions(view: .agenda, hub: hub)
  let design = WidgetCalendarComplications.design(kind, options: options)
  let period = CalendarPeriods.period(kind: .agenda, now: now, offset: 0, calendar: calendar)
  let load =
    answered
    ? CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
    : CalendarLoad(
      calendars: [], reads: [:], cached: [period.rangeKey: CalendarCachedRange(events: events, updatedAt: now.addingTimeInterval(-3600))],
      paired: true)
  let data = WidgetCalendarComplications.data(options: options, load: load, now: now, calendar: calendar, locale: locale, languages: en)
  return WidgetInterpreter(design: design, data: data, locale: locale, languages: en).draw(family)
}

private func hasNotice(_ draw: WidgetDraw) -> Bool {
  flat(draw).contains { if case .notice = $0 { return true } else { return false } }
}

@Suite("Calendar complications")
struct WidgetCalendarComplicationTests {
  @Test("every complication has a tree for each of its families, inside the bounds, with no notice")
  func everyFamily() throws {
    for kind in WidgetCalendarComplications.Kind.allCases {
      let json = WidgetCalendarComplications.document(kind, options: WidgetCalendarOptions())
      let state = WidgetDecodeGuard()
      let decoder = JSONDecoder()
      decoder.userInfo[.widgetGuard] = state
      let design = try decoder.decode(WidgetDesign.self, from: Data(json.utf8))
      #expect(state.refused == 0, "\(kind) is past the bounds")
      #expect(Set(design.sizes.keys) == Set(kind.families), "\(kind) offers the families it has trees for")
      for family in kind.families {
        #expect(!hasNotice(complicationDraw(kind, family, events: [complicationEvent("1", "Dentist", hour: 15)])), "\(kind) \(family)")
        #expect(!hasNotice(complicationDraw(kind, family, events: [])), "\(kind) \(family) empty")
      }
    }
  }

  // MARK: Next event

  @Test("next event: the rectangular face draws the title, the time range and the calendar colour")
  func nextRectangular() {
    let drawn = complicationDraw(.nextEvent, .accessoryRectangular, events: [
      complicationEvent("1", "Team meeting", hour: 15.5, hours: 0.75, color: "#60A5FA"), complicationEvent("2", "Gym", hour: 19),
    ])
    #expect(complicationWords(drawn) == ["Next", "Team meeting", "15:30 – 16:15"])
    #expect(complicationInks(drawn) == [.hex("#60A5FA")])
  }

  @Test("next event: the inline face reads the start time and the title")
  func nextInline() {
    let drawn = complicationDraw(.nextEvent, .accessoryInline, events: [complicationEvent("1", "Dentist", hour: 15.5)])
    #expect(complicationWords(drawn) == ["15:30 Dentist"])
  }

  @Test("next event: an event that is running says now, and an event that ended is gone")
  func nextRunning() {
    let events = [complicationEvent("1", "Standup", hour: 11, hours: 1), complicationEvent("2", "Old", hour: 8), complicationEvent("3", "Gym", hour: 19)]
    #expect(complicationWords(complicationDraw(.nextEvent, .accessoryInline, events: events)) == ["now Standup"])
    let later = complicationNow.addingTimeInterval(3600)
    #expect(complicationWords(complicationDraw(.nextEvent, .accessoryInline, events: events, now: later)) == ["19:00 Gym"])
  }

  @Test("next event: an all-day event is skipped while a timed one is left today, shown when none is")
  func nextAllDay() {
    let holiday = complicationEvent("h", "Holiday", hour: 0, hours: 24, allDay: true)
    let withTimed = complicationDraw(.nextEvent, .accessoryInline, events: [holiday, complicationEvent("1", "Dentist", hour: 15)])
    #expect(complicationWords(withTimed) == ["15:00 Dentist"])
    let alone = complicationDraw(.nextEvent, .accessoryInline, events: [holiday, complicationEvent("o", "Old", hour: 8)])
    #expect(complicationWords(alone) == ["All day Holiday"])
  }

  @Test("next event: with nothing today the first event of a later day is next, and with nothing at all the empty text shows")
  func nextLaterAndEmpty() {
    let tomorrow = complicationDraw(.nextEvent, .accessoryInline, events: [complicationEvent("1", "Dentist", hour: 9, days: 1)])
    #expect(complicationWords(tomorrow) == ["Tomorrow 09:00 Dentist"])
    #expect(complicationWords(complicationDraw(.nextEvent, .accessoryInline, events: [])) == ["Nothing scheduled"])
    #expect(complicationWords(complicationDraw(.nextEvent, .accessoryRectangular, events: [])).contains("Nothing scheduled"))
  }

  @Test("each complication reads only the calendars its own pick names")
  func calendarPick() {
    let events = [complicationEvent("1", "Dentist", hour: 15)]
    #expect(complicationWords(complicationDraw(.nextEvent, .accessoryInline, events: events, hub: ["c"])) == ["15:00 Dentist"])
    #expect(complicationWords(complicationDraw(.nextEvent, .accessoryInline, events: events, hub: ["other"])) == ["Nothing scheduled"])
  }

  @Test("the timeline has an entry now and one at every start and end inside the horizon, never an all-day edge")
  func entryDates() {
    let events = [
      complicationEvent("1", "A", hour: 12, hours: 1), complicationEvent("2", "B", hour: 13, hours: 1),
      complicationEvent("3", "Far", hour: 0, hours: 1, days: 2), complicationEvent("4", "Day", hour: 0, hours: 24, allDay: true),
      complicationEvent("5", "Old", hour: 8, hours: 1),
    ]
    let dates = WidgetCalendarComplications.entryDates(.nextEvent, events: events, now: complicationNow)
    let hours = dates.map { $0.timeIntervalSince(utc().startOfDay(for: complicationNow)) / 3600 }
    #expect(hours == [11.5, 12, 13, 14])
  }

  @Test("next event: when the hub does not answer, the last known events are still drawn")
  func nextOffline() {
    let drawn = complicationDraw(.nextEvent, .accessoryInline, events: [complicationEvent("1", "Dentist", hour: 15)], answered: false)
    #expect(complicationWords(drawn) == ["15:00 Dentist"])
  }

  // MARK: Today

  @Test("today: the header and the next three events still to come today, with the running one first")
  func todayThree() {
    let drawn = complicationDraw(.today, .accessoryRectangular, events: [
      complicationEvent("0", "Old", hour: 8), complicationEvent("1", "Standup", hour: 11, hours: 1, color: "#111111"),
      complicationEvent("2", "Dentist", hour: 15.5, color: "#222222"), complicationEvent("3", "Gym", hour: 18),
      complicationEvent("4", "Dinner", hour: 20), complicationEvent("5", "Tomorrow", hour: 9, days: 1),
      complicationEvent("6", "Holiday", hour: 0, hours: 24, allDay: true),
    ])
    #expect(complicationWords(drawn) == ["Today", "now", "Standup", "15:30", "Dentist", "18:00", "Gym"])
    #expect(complicationInks(drawn) == [.hex("#111111"), .hex("#222222"), .hex("#336699")])
  }

  @Test("today: tomorrow's events and all-day events are not today's list")
  func todayStopsAtMidnight() {
    let drawn = complicationDraw(.today, .accessoryRectangular, events: [
      complicationEvent("1", "Dentist", hour: 15.5), complicationEvent("5", "Tomorrow", hour: 9, days: 1),
      complicationEvent("6", "Holiday", hour: 0, hours: 24, allDay: true),
    ])
    #expect(complicationWords(drawn) == ["Today", "15:30", "Dentist"])
  }

  @Test("today: with nothing left today only the header and the empty text show")
  func todayEmpty() {
    let drawn = complicationDraw(.today, .accessoryRectangular, events: [complicationEvent("1", "Tomorrow", hour: 9, days: 1)])
    #expect(complicationWords(drawn) == ["Today", "Nothing scheduled"])
  }

  // MARK: Free until

  private func tones(_ draw: WidgetDraw) -> [DrawInk] {
    flat(draw).compactMap { if case .text(_, _, _, let ink, _, _, _) = $0 { return ink } else { return nil } }
  }

  @Test("free until: nothing running says free until the next start, in the success tone")
  func freeUntilNext() {
    let events = [complicationEvent("1", "Dentist", hour: 15.5), complicationEvent("2", "Day", hour: 0, hours: 24, allDay: true)]
    let inline = complicationDraw(.freeUntil, .accessoryInline, events: events)
    #expect(complicationWords(inline) == ["Free until 15:30"])
    let rect = complicationDraw(.freeUntil, .accessoryRectangular, events: events)
    #expect(complicationWords(rect) == ["Free until 15:30"])
    #expect(tones(inline) == [.role(.success)])
  }

  @Test("free until: an event running, or events back to back, say busy until the end of the stretch, in the warning tone")
  func busyUntilChain() {
    let events = [
      complicationEvent("1", "A", hour: 11, hours: 1), complicationEvent("2", "B", hour: 12, hours: 1.25),
      complicationEvent("3", "After a gap", hour: 14, hours: 1),
    ]
    let inline = complicationDraw(.freeUntil, .accessoryInline, events: events)
    #expect(complicationWords(inline) == ["Busy until 13:15"])
    #expect(tones(inline) == [.role(.warning)])
  }

  @Test("free until: with nothing timed to come it just says free")
  func freeClear() {
    let drawn = complicationDraw(.freeUntil, .accessoryInline, events: [complicationEvent("1", "Day", hour: 0, hours: 24, allDay: true)])
    #expect(complicationWords(drawn) == ["Free"])
  }

  // MARK: Countdown

  private func ring(_ draw: WidgetDraw) -> Double? {
    for node in flat(draw) { if case .gauge(let fraction, _, _, _, _) = node { return fraction } }
    return nil
  }

  @Test("countdown: the ring fills across the hour before the start and the centre counts the minutes")
  func countdownFills() {
    // 30 minutes to go: half the hour, "30 min".
    let half = complicationDraw(.countdown, .accessoryCircular, events: [complicationEvent("1", "Dentist", hour: 12)])
    #expect(ring(half) == 0.5)
    #expect(complicationWords(half) == ["30", "min"])
    // 90 minutes to go is beyond the window: an empty ring and the start time instead of a number.
    let far = complicationDraw(.countdown, .accessoryCircular, events: [complicationEvent("1", "Dentist", hour: 13)])
    #expect(ring(far) == 0)
    #expect(complicationWords(far) == ["13:00", ""])
    // The ring takes the calendar colour of the event.
    #expect(flat(half).contains { if case .gauge(_, _, _, let ink, _) = $0 { return ink == .hex("#336699") } else { return false } })
  }

  @Test("countdown: a running event empties the ring toward its end and counts the minutes left")
  func countdownRunning() {
    let drawn = complicationDraw(.countdown, .accessoryCircular, events: [complicationEvent("1", "Standup", hour: 11.25, hours: 1)])
    // A quarter of the hour is gone: three quarters of the ring is left, and 45 minutes.
    #expect(ring(drawn) == 0.75)
    #expect(complicationWords(drawn) == ["45", "min"])
  }

  @Test("countdown: the corner reads the minutes, and nothing coming reads the empty text")
  func countdownCorner() {
    let corner = complicationDraw(.countdown, .accessoryCorner, events: [complicationEvent("1", "Dentist", hour: 12)])
    #expect(complicationWords(corner) == ["30", "min"])
    let none = complicationDraw(.countdown, .accessoryCircular, events: [])
    #expect(ring(none) == nil)
    #expect(complicationWords(none).count == 1)
  }

  @Test("countdown: the timeline ticks on every minute of the hour before the start, anchored on the start")
  func countdownTicks() {
    let events = [complicationEvent("1", "Dentist", hour: 12)]
    let dates = WidgetCalendarComplications.entryDates(.countdown, events: events, now: complicationNow)
    let hours = dates.map { $0.timeIntervalSince(utc().startOfDay(for: complicationNow)) / 3600 }
    // now, then 11:31 ... 12:00 each minute, then the end (13:00).
    #expect(hours.first == 11.5)
    #expect(hours.count == 1 + 30 + 1)
    #expect(hours[1] == 11.5 + 1.0 / 60)
    #expect(hours.last == 13)
    // The next-event timeline of the same events has no minute ticks.
    #expect(WidgetCalendarComplications.entryDates(.nextEvent, events: events, now: complicationNow).count == 3)
  }
}
