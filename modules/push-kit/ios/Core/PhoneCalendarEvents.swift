import Foundation

/// One event of the iPhone's own calendars as the APP is told it, for the preview of the lock-screen calendar
/// (planning#1729). Milliseconds on the viewer's local clock: a timed event is its instants, an all-day event a run of
/// LOCAL midnights (`endMs` the midnight after its last day), exactly as `CalendarEventItem` holds it. It is NOT the hub
/// wire's convention, whose all-day events are UTC midnights: the app moves those to local ones before it merges the two.
public struct PhoneEventRow: Equatable, Sendable {
  public let id: String
  public let calendarId: String
  public let title: String
  public let startMs: Double
  public let endMs: Double
  public let allDay: Bool

  public init(id: String, calendarId: String, title: String, startMs: Double, endMs: Double, allDay: Bool) {
    self.id = id
    self.calendarId = calendarId
    self.title = title
    self.startMs = startMs
    self.endMs = endMs
    self.allDay = allDay
  }

  /// What crosses to the app. The calendar's colour and the source are not in it: the preview draws in one colour, and
  /// the caller asked for the phone's.
  public var body: [String: Any] {
    ["id": id, "calendarId": calendarId, "title": title, "startMs": startMs, "endMs": endMs, "allDay": allDay]
  }
}

/// The bounds of that read, and its mapping. Pure: no EventKit, no clock.
public enum PhoneCalendarEvents {
  /// The longest span one call reads, in days of twenty-four hours.
  public static let maxDays = 31
  /// The most calendars one call names, and the most events it answers (the earliest are kept).
  public static let maxIds = 100
  public static let maxEvents = 500

  private static let dayMs: Double = 86_400_000

  /// The span asked for; nil when it is not one: unreadable numbers, an end that is not after the start, or more than
  /// `maxDays`.
  public static func range(startMs: Double, endMs: Double) -> DateInterval? {
    guard startMs.isFinite, endMs.isFinite, startMs >= 0, endMs > startMs, endMs - startMs <= Double(maxDays) * dayMs else { return nil }
    return DateInterval(start: Date(timeIntervalSince1970: startMs / 1000), end: Date(timeIntervalSince1970: endMs / 1000))
  }

  /// The calendars asked for: each once, in the order given, none empty, `maxIds` at most.
  public static func ids(_ ids: [String]) -> [String] {
    var seen = Set<String>()
    return Array(ids.filter { !$0.isEmpty && seen.insert($0).inserted }.prefix(maxIds))
  }

  /// The rows of `events`, the earliest first, `maxEvents` at most.
  public static func rows(_ events: [CalendarEventItem]) -> [PhoneEventRow] {
    events.sorted { ($0.start, $0.key) < ($1.start, $1.key) }.prefix(maxEvents).map {
      PhoneEventRow(
        id: $0.id, calendarId: $0.calendarId, title: $0.title, startMs: ($0.start.timeIntervalSince1970 * 1000).rounded(),
        endMs: ($0.end.timeIntervalSince1970 * 1000).rounded(), allDay: $0.allDay)
    }
  }
}

/// What the watch was last queued of the calendar choice (planning#1408). The watch gets `watchBody` only (the hub's
/// calendars): a choice whose body is the one already queued is not queued again, so changing the lines or a calendar of
/// the phone sends nothing. A hand-over that failed records nothing, and a transfer that ended in an error is forgotten:
/// the same choice is tried again at the next offer.
public struct WatchCalendarQueue {
  public enum Outcome: Equatable, Sendable {
    case queued
    case unchanged
    case failed
  }

  private var queuedHubIds: [String]?

  public init() {}

  /// `send` hands the body to the watch and says whether it took it.
  public mutating func offer(_ selection: LockCalendarSelection, send: ([String: Any]) -> Bool) -> Outcome {
    guard selection.hubIds != queuedHubIds else { return .unchanged }
    guard send(selection.watchBody) else { return .failed }
    queuedHubIds = selection.hubIds
    return .queued
  }

  /// A queued body the watch never got (the transfer ended in an error). When it is the one last queued it is forgotten,
  /// so the next offer queues the same choice again; an older body, replaced since, changes nothing.
  public mutating func undelivered(_ body: [String: Any]) {
    guard let lost = LockCalendarSelection(watchBody: body), lost.hubIds == queuedHubIds else { return }
    queuedHubIds = nil
  }
}
