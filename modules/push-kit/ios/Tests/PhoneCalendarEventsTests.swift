import Foundation
import Testing

@testable import PushKitCore

// What the app is told of the iPhone's own events, for the preview of the lock-screen calendar (planning#1729): a bounded
// request, and rows on the viewer's local clock.

private let day: Double = 86_400_000
private let start: Double = 1_800_000_000_000

private func item(_ id: String, at offset: TimeInterval, length: TimeInterval = 3600, allDay: Bool = false, calendar: String = "home")
  -> CalendarEventItem
{
  let from = Date(timeIntervalSince1970: start / 1000 + offset)
  return CalendarEventItem(
    id: id, calendarId: calendar, source: .phone, title: "Title \(id)", start: from, end: from.addingTimeInterval(length),
    allDay: allDay, colorHex: "#336699")
}

@Suite("Phone calendar events for the app")
struct PhoneCalendarEventsTests {
  @Test("a range that ends after it starts, within the most days, is read as it is")
  func acceptsRange() {
    let range = PhoneCalendarEvents.range(startMs: start, endMs: start + 7 * day)
    #expect(range == DateInterval(start: Date(timeIntervalSince1970: start / 1000), duration: 7 * 86_400))
    #expect(PhoneCalendarEvents.range(startMs: start, endMs: start + Double(PhoneCalendarEvents.maxDays) * day) != nil)
  }

  @Test("an empty, reversed, too long or unreadable range is refused")
  func refusesRange() {
    #expect(PhoneCalendarEvents.range(startMs: start, endMs: start) == nil)
    #expect(PhoneCalendarEvents.range(startMs: start, endMs: start - day) == nil)
    #expect(PhoneCalendarEvents.range(startMs: start, endMs: start + Double(PhoneCalendarEvents.maxDays) * day + 1) == nil)
    #expect(PhoneCalendarEvents.range(startMs: .nan, endMs: start) == nil)
    #expect(PhoneCalendarEvents.range(startMs: start, endMs: .infinity) == nil)
    #expect(PhoneCalendarEvents.range(startMs: -1, endMs: start) == nil)
  }

  @Test("the calendars asked for are each named once, none empty, and no more than the bound")
  func boundsIds() {
    #expect(PhoneCalendarEvents.ids(["b", "", "a", "b"]) == ["b", "a"])
    let many = (0..<(PhoneCalendarEvents.maxIds + 20)).map { "c\($0)" }
    #expect(PhoneCalendarEvents.ids(many) == Array(many.prefix(PhoneCalendarEvents.maxIds)))
  }

  @Test("the rows are the earliest events first, and no more than the bound")
  func boundsRows() {
    let rows = PhoneCalendarEvents.rows([item("late", at: 7200), item("early", at: 0)])
    #expect(rows.map(\.id) == ["early", "late"])
    let many = (0..<(PhoneCalendarEvents.maxEvents + 5)).reversed().map { item("e\($0)", at: TimeInterval($0) * 60) }
    let bounded = PhoneCalendarEvents.rows(many)
    #expect(bounded.count == PhoneCalendarEvents.maxEvents)
    #expect(bounded.first?.id == "e0")
  }

  @Test("a row carries what the preview reads, in milliseconds")
  func rowBody() throws {
    let row = try #require(PhoneCalendarEvents.rows([item("e1", at: 1800, length: 5400)]).first)
    #expect(row == PhoneEventRow(id: "e1", calendarId: "home", title: "Title e1", startMs: start + 1_800_000, endMs: start + 7_200_000, allDay: false))
    let body = row.body
    #expect(body["id"] as? String == "e1")
    #expect(body["calendarId"] as? String == "home")
    #expect(body["title"] as? String == "Title e1")
    #expect(body["startMs"] as? Double == start + 1_800_000)
    #expect(body["endMs"] as? Double == start + 7_200_000)
    #expect(body["allDay"] as? Bool == false)
    #expect(body.count == 6)
  }

  @Test("an all-day event stays a run of LOCAL midnights, the end the midnight after its last day")
  func allDayIsLocal() throws {
    var rome = Calendar(identifier: .gregorian)
    rome.timeZone = try #require(TimeZone(identifier: "Europe/Rome"))
    let first = try #require(rome.date(from: DateComponents(year: 2027, month: 1, day: 4)))
    let after = try #require(rome.date(from: DateComponents(year: 2027, month: 1, day: 6)))
    let event = CalendarEventItem(
      id: "fair", calendarId: "home", source: .phone, title: "Fair", start: first, end: after, allDay: true, colorHex: "#336699")
    let row = try #require(PhoneCalendarEvents.rows([event]).first)
    #expect(row.allDay)
    // Local midnight in Rome is 23:00 UTC of the day before: the row is NOT moved to UTC midnights.
    #expect(row.startMs == first.timeIntervalSince1970 * 1000)
    #expect(row.endMs == after.timeIntervalSince1970 * 1000)
    #expect(row.startMs.truncatingRemainder(dividingBy: day) != 0)
  }
}

@Suite("The calendar choice queued for the watch")
struct WatchCalendarQueueTests {
  private func hubIds(_ body: [String: Any]) -> [String]? { body["hubIds"] as? [String] }

  @Test("the first choice is queued, and the same watch body is not queued again")
  func queuesOnce() {
    var queue = WatchCalendarQueue()
    var sent: [[String]] = []
    let send: ([String: Any]) -> Bool = { sent.append(self.hubIds($0) ?? []); return true }
    #expect(queue.offer(LockCalendarSelection(hubIds: ["a"], phoneIds: [], lines: .compact), send: send) == .queued)
    // The lines and the phone's calendars are not in what the watch gets: changing them queues nothing.
    #expect(queue.offer(LockCalendarSelection(hubIds: ["a"], phoneIds: [], lines: .large), send: send) == .unchanged)
    #expect(queue.offer(LockCalendarSelection(hubIds: ["a"], phoneIds: ["p"], lines: .compact), send: send) == .unchanged)
    #expect(sent == [["a"]])
    #expect(queue.offer(LockCalendarSelection(hubIds: ["a", "b"], phoneIds: ["p"], lines: .compact), send: send) == .queued)
    #expect(sent == [["a"], ["a", "b"]])
  }

  @Test("a choice that could not be queued is tried again, the same one included")
  func retriesFailure() {
    var queue = WatchCalendarQueue()
    var attempts = 0
    var accepts = false
    let send: ([String: Any]) -> Bool = { _ in attempts += 1; return accepts }
    let choice = LockCalendarSelection(hubIds: ["a"], phoneIds: [], lines: .compact)
    #expect(queue.offer(choice, send: send) == .failed)
    #expect(queue.offer(choice, send: send) == .failed)
    accepts = true
    #expect(queue.offer(choice, send: send) == .queued)
    #expect(queue.offer(choice, send: send) == .unchanged)
    #expect(attempts == 3)
  }

  @Test("a transfer that ended in an error is queued again at the next offer, unless a newer choice replaced it")
  func retriesUndelivered() {
    var queue = WatchCalendarQueue()
    var sent: [[String]] = []
    let send: ([String: Any]) -> Bool = { sent.append(self.hubIds($0) ?? []); return true }
    let first = LockCalendarSelection(hubIds: ["a"])
    let second = LockCalendarSelection(hubIds: ["a", "b"])
    _ = queue.offer(first, send: send)
    queue.undelivered(first.watchBody)
    #expect(queue.offer(first, send: send) == .queued)
    _ = queue.offer(second, send: send)
    // The older transfer, cancelled for the newer one, says nothing of the newer.
    queue.undelivered(first.watchBody)
    queue.undelivered(["kind": "watch-favourites"])
    #expect(queue.offer(second, send: send) == .unchanged)
    #expect(sent == [["a"], ["a"], ["a", "b"]])
  }

  @Test("an emptied choice is queued too, so the watch forgets what it drew")
  func queuesEmpty() {
    var queue = WatchCalendarQueue()
    var sent: [[String]] = []
    let send: ([String: Any]) -> Bool = { sent.append(self.hubIds($0) ?? ["?"]); return true }
    _ = queue.offer(LockCalendarSelection(hubIds: ["a"]), send: send)
    #expect(queue.offer(.nothing, send: send) == .queued)
    #expect(sent == [["a"], []])
  }
}
