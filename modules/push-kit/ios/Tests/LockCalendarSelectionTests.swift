import Foundation
import Testing

@testable import PushKitCore

// The global choice of the calendars the lock-screen widgets and the watch complications read (planning#1408).

private func event(_ id: String, _ title: String, calendar: String, hour: Double) -> CalendarEventItem {
  let start = complicationNow.addingTimeInterval((hour - 11.5) * 3600)
  return CalendarEventItem(
    id: id, calendarId: calendar, source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false,
    colorHex: "#336699")
}

/// What the next-event complication draws inline for a hub that answered `events`, read with `selection`.
private func inline(_ selection: LockCalendarSelection, events: [CalendarEventItem]) -> [String] {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "UTC")!
  calendar.firstWeekday = 2
  let options = selection.options(readsPhone: false)
  let period = CalendarPeriods.period(kind: .agenda, now: complicationNow, offset: 0, calendar: calendar)
  let load = CalendarLoad(calendars: [], reads: [period.rangeKey: .answered(events, truncated: false)], cached: [:], paired: true)
  let locale = Locale(identifier: "en_GB")
  let data = WidgetCalendarComplications.data(
    options: options, load: load, now: complicationNow, calendar: calendar, locale: locale, languages: ["en"])
  let design = WidgetCalendarComplications.design(.nextEvent, options: options)
  return complicationWords(WidgetInterpreter(design: design, data: data, locale: locale, languages: ["en"]).draw(.accessoryInline))
}

@Suite("Lock screen calendar selection")
struct LockCalendarSelectionTests {
  @Test("an absent or unreadable value reads everything")
  func defaultsToEverything() {
    #expect(LockCalendarSelection.decode(nil) == .everything)
    #expect(LockCalendarSelection.decode(Data("nope".utf8)) == .everything)
    #expect(LockCalendarSelection.everything.all)
  }

  @Test("the value survives a round trip, and the lists are kept while it is on")
  func roundTrip() throws {
    let selection = LockCalendarSelection(all: true, hubIds: ["family"], phoneIds: ["p1"])
    let data = try JSONEncoder().encode(selection)
    #expect(LockCalendarSelection.decode(data) == selection)
  }

  @Test("the store writes and reads the same value, and an empty directory reads everything")
  func store() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("lock-calendar-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let store = LockCalendarStore(directory: directory)
    #expect(store.load() == .everything)
    let picked = LockCalendarSelection(all: false, hubIds: ["family", "home"], phoneIds: [])
    #expect(store.save(picked))
    #expect(store.load() == picked)
  }

  @Test("all calendars: no pick on either source")
  func allCalendars() {
    let options = LockCalendarSelection(all: true, hubIds: ["family"], phoneIds: ["p1"]).options(readsPhone: true)
    #expect(options.hub == nil && options.phone == nil && !options.nothingSelected)
  }

  @Test("picks of both sources are passed as they are")
  func picks() {
    let options = LockCalendarSelection(all: false, hubIds: ["family"], phoneIds: ["p1"]).options(readsPhone: true)
    #expect(options.hub == ["family"] && options.phone == ["p1"])
  }

  @Test("a source with no pick reads nothing while the other has some: an empty list would mean all")
  func emptySourceReadsNothing() {
    let hubOnly = LockCalendarSelection(all: false, hubIds: ["family"], phoneIds: []).options(readsPhone: true)
    #expect(hubOnly.phone == [LockCalendarSelection.noCalendar])
    let phoneOnly = LockCalendarSelection(all: false, hubIds: [], phoneIds: ["p1"]).options(readsPhone: true)
    #expect(phoneOnly.hub == [LockCalendarSelection.noCalendar])
  }

  @Test("no pick at all is the empty state, not all")
  func nothingPicked() {
    #expect(LockCalendarSelection(all: false).options(readsPhone: true).nothingSelected)
  }

  @Test("on the watch the phone's picks do not apply: a phone-only choice is the empty state there")
  func watchIgnoresPhone() {
    let selection = LockCalendarSelection(all: false, hubIds: [], phoneIds: ["p1"])
    #expect(selection.options(readsPhone: false).nothingSelected)
    #expect(!selection.options(readsPhone: true).nothingSelected)
    #expect(LockCalendarSelection(all: false, hubIds: ["family"], phoneIds: ["p1"]).options(readsPhone: false).phone == nil)
  }

  @Test("the look of the base options is kept")
  func keepsLook() {
    let base = WidgetCalendarOptions(view: .week, firstWeekday: .sunday, accent: .success, background: .info)
    let options = LockCalendarSelection(all: false, hubIds: ["family"]).options(base: base, readsPhone: true)
    #expect(options.view == .week && options.firstWeekday == .sunday && options.accent == .success && options.background == .info)
  }

  @Test("the watch body carries the hub picks only and decodes back")
  func watchBody() {
    let selection = LockCalendarSelection(all: false, hubIds: ["family"], phoneIds: ["p1"])
    #expect(selection.watchBody["phoneIds"] == nil)
    #expect(LockCalendarSelection(watchBody: selection.watchBody) == LockCalendarSelection(all: false, hubIds: ["family"], phoneIds: []))
    #expect(LockCalendarSelection(watchBody: ["kind": "watch-favourites"]) == nil)
    #expect(LockCalendarSelection(watchBody: ["kind": LockCalendarSelection.watchKind, "all": "yes"]) == nil)
  }

  @Test("a complication draws only the events of the calendars the choice names")
  func complicationFilters() {
    let events = [
      event("1", "Family dinner", calendar: "family", hour: 12), event("2", "Standup", calendar: "work", hour: 13),
    ]
    #expect(inline(.everything, events: events) == ["12:00 Family dinner"])
    #expect(inline(LockCalendarSelection(all: false, hubIds: ["work"]), events: events) == ["13:00 Standup"])
    #expect(inline(LockCalendarSelection(all: false, hubIds: ["family", "work"]), events: events) == ["12:00 Family dinner"])
  }

  @Test("an empty choice draws no event on a complication")
  func complicationEmptyChoice() {
    let events = [event("1", "Family dinner", calendar: "family", hour: 12)]
    #expect(!inline(LockCalendarSelection(all: false), events: events).contains("12:00 Family dinner"))
  }
}
