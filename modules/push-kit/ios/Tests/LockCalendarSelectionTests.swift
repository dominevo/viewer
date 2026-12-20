import Foundation
import Testing

@testable import PushKitCore

// The global choice of the calendars the lock-screen widgets and the watch complications read (planning#1408). Only the
// calendars explicitly picked are read: there is no "all" (planning#1415).

private func event(_ id: String, _ title: String, calendar: String, hour: Double) -> CalendarEventItem {
  let start = complicationNow.addingTimeInterval((hour - 11.5) * 3600)
  return CalendarEventItem(
    id: id, calendarId: calendar, source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false,
    colorHex: "#336699")
}

private let chooseNotice = "Choose calendars in the widget settings"

/// What the next-event complication draws for a hub that answered `events`, read with `selection`: the inline words and
/// the notice the widget carries.
private func inline(_ selection: LockCalendarSelection, events: [CalendarEventItem]) -> (words: [String], notice: String?) {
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
  let words = complicationWords(WidgetInterpreter(design: design, data: data, locale: locale, languages: ["en"]).draw(.accessoryInline))
  guard case .text(let banner)? = data.records["cal"]?["banner"] else { return (words, nil) }
  return (words, banner.isEmpty ? nil : banner)
}

@Suite("Lock screen calendar selection")
struct LockCalendarSelectionTests {
  @Test("an absent or unreadable value is the empty choice, not everything")
  func defaultsToNothing() {
    #expect(LockCalendarSelection.decode(nil) == .nothing)
    #expect(LockCalendarSelection.decode(Data("nope".utf8)) == .nothing)
    #expect(LockCalendarSelection.nothing.hubIds.isEmpty && LockCalendarSelection.nothing.phoneIds.isEmpty)
  }

  @Test("the value survives a round trip")
  func roundTrip() throws {
    let selection = LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"])
    let data = try JSONEncoder().encode(selection)
    #expect(LockCalendarSelection.decode(data) == selection)
  }

  @Test("the store writes and reads the same value, and an empty directory reads nothing")
  func store() throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent("lock-calendar-\(UUID().uuidString)")
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let store = LockCalendarStore(directory: directory)
    #expect(store.load() == .nothing)
    let picked = LockCalendarSelection(hubIds: ["family", "home"], phoneIds: [])
    #expect(store.save(picked))
    #expect(store.load() == picked)
  }

  @Test("picks of both sources are passed as they are")
  func picks() {
    let options = LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"]).options(readsPhone: true)
    #expect(options.hub == ["family"] && options.phone == ["p1"])
  }

  @Test("a source with no pick reads nothing")
  func emptySourceReadsNothing() {
    let hubOnly = CalendarWidgetConfig.options(LockCalendarSelection(hubIds: ["family"]).options(readsPhone: true))
    #expect(hubOnly.phoneCalendarIds == [] && hubOnly.hubCalendarIds == ["family"])
    let phoneOnly = CalendarWidgetConfig.options(LockCalendarSelection(phoneIds: ["p1"]).options(readsPhone: true))
    #expect(phoneOnly.hubCalendarIds == [] && phoneOnly.phoneCalendarIds == ["p1"])
  }

  @Test("no pick at all selects nothing")
  func nothingPicked() {
    #expect(CalendarWidgetConfig.options(LockCalendarSelection.nothing.options(readsPhone: true)).selectsNothing)
  }

  @Test("on the watch the phone's picks do not apply: a phone-only choice selects nothing there")
  func watchIgnoresPhone() {
    let selection = LockCalendarSelection(phoneIds: ["p1"])
    #expect(CalendarWidgetConfig.options(selection.options(readsPhone: false)).selectsNothing)
    #expect(!CalendarWidgetConfig.options(selection.options(readsPhone: true)).selectsNothing)
    #expect(LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"]).options(readsPhone: false).phone == [])
  }

  @Test("the look of the base options is kept")
  func keepsLook() {
    let base = WidgetCalendarOptions(view: .week, firstWeekday: .sunday, accent: .success, background: .info)
    let options = LockCalendarSelection(hubIds: ["family"]).options(base: base, readsPhone: true)
    #expect(options.view == .week && options.firstWeekday == .sunday && options.accent == .success && options.background == .info)
  }

  @Test("the watch body carries the hub picks only and decodes back")
  func watchBody() {
    let selection = LockCalendarSelection(hubIds: ["family"], phoneIds: ["p1"])
    #expect(selection.watchBody["phoneIds"] == nil)
    #expect(LockCalendarSelection(watchBody: selection.watchBody) == LockCalendarSelection(hubIds: ["family"], phoneIds: []))
    #expect(LockCalendarSelection(watchBody: ["kind": "watch-favourites"]) == nil)
    #expect(LockCalendarSelection(watchBody: ["kind": LockCalendarSelection.watchKind, "hubIds": "family"]) == nil)
  }

  @Test("a complication draws only the events of the calendars the choice names")
  func complicationFilters() {
    let events = [
      event("1", "Family dinner", calendar: "family", hour: 12), event("2", "Standup", calendar: "work", hour: 13),
    ]
    #expect(inline(LockCalendarSelection(hubIds: ["work"]), events: events).words == ["13:00 Standup"])
    #expect(inline(LockCalendarSelection(hubIds: ["family", "work"]), events: events).words == ["12:00 Family dinner"])
  }

  @Test("an empty choice draws no event on a complication and says where to choose")
  func complicationEmptyChoice() {
    let events = [event("1", "Family dinner", calendar: "family", hour: 12)]
    let drawn = inline(.nothing, events: events)
    #expect(!drawn.words.contains("12:00 Family dinner"))
    #expect(drawn.notice == chooseNotice)
  }
}
