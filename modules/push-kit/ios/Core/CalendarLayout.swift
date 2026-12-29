import Foundation

// Merge, order and layout of events. Pure: the views only draw what these return.

/// What a read of the hub came to. `unanswered` (no credential, a refusal, no connection, a body that does not decode)
/// is NOT the same as `answered([])` (the hub said it has nothing): the first keeps the last events, the second clears them.
public enum CalendarHubRead: Equatable, Sendable {
  case answered([CalendarEventItem], truncated: Bool)
  case unanswered
}

/// The last events the hub answered for one range, and when.
public struct CalendarCachedRange: Codable, Equatable, Sendable {
  public let events: [CalendarEventItem]
  public let updatedAt: Date
  /// The hub stopped at its event ceiling: the list is a prefix, and is served back as one.
  public let truncated: Bool

  public init(events: [CalendarEventItem], updatedAt: Date, truncated: Bool = false) {
    self.events = events
    self.updatedAt = updatedAt
    self.truncated = truncated
  }

  public init(from decoder: Decoder) throws {
    let values = try decoder.container(keyedBy: CodingKeys.self)
    events = try values.decode([CalendarEventItem].self, forKey: .events)
    updatedAt = try values.decode(Date.self, forKey: .updatedAt)
    truncated = try values.decodeIfPresent(Bool.self, forKey: .truncated) ?? false
  }
}

/// How current the hub half of a list is.
public enum CalendarHubFreshness: Equatable, Sendable {
  /// The hub answered just now.
  case fresh
  /// The hub did not answer: these are the events of the last answer, at that time.
  case stale(Date)
  /// The hub never answered for this range (not paired, or never reached).
  case unknown
}

public struct CalendarMerged: Equatable, Sendable {
  public let events: [CalendarEventItem]
  public let hub: CalendarHubFreshness
}

public enum CalendarLayout {
  /// Hub answer (or its cache) plus the phone's events, in one ordered list.
  public static func merge(hub: CalendarHubRead, cached: CalendarCachedRange?, phone: [CalendarEventItem]) -> CalendarMerged {
    let hubEvents: [CalendarEventItem]
    let freshness: CalendarHubFreshness
    switch hub {
    case .answered(let events, _):
      hubEvents = events
      freshness = .fresh
    case .unanswered:
      hubEvents = cached?.events ?? []
      freshness = cached.map { .stale($0.updatedAt) } ?? .unknown
    }
    return CalendarMerged(events: ordered(hubEvents + phone), hub: freshness)
  }

  /// The events without the phone copies of a hub event: the same calendar synced on the phone shows up in both
  /// sources, and the hub one is kept. A copy has the same title, start, end and all-day flag; same-source events are
  /// never compared. Call it on the events that SURVIVED the selection and the hidden-calendar filter, never before:
  /// a hub event that is not drawn must not take its picked phone copy with it.
  public static func withoutHubCopies(_ events: [CalendarEventItem]) -> [CalendarEventItem] {
    struct Shape: Hashable {
      let title: String, start: Date, end: Date, allDay: Bool
    }
    func shape(_ event: CalendarEventItem) -> Shape { Shape(title: event.title, start: event.start, end: event.end, allDay: event.allDay) }
    let hub = Set(events.filter { $0.source == .hub }.map(shape))
    return events.filter { $0.source == .hub || !hub.contains(shape($0)) }
  }

  /// All-day first, then by start, longer first, title, key. One entry per `key`.
  public static func ordered(_ events: [CalendarEventItem]) -> [CalendarEventItem] {
    var seen = Set<String>()
    return events.filter { seen.insert($0.key).inserted }.sorted { a, b in
      if a.allDay != b.allDay { return a.allDay }
      if a.start != b.start { return a.start < b.start }
      if a.end != b.end { return a.end > b.end }
      if a.title != b.title { return a.title < b.title }
      return a.key < b.key
    }
  }

  /// Whether the event touches the local day `[dayStart, nextDay)`. An event with no length sits on its start day.
  public static func touches(_ event: CalendarEventItem, dayStart: Date, nextDay: Date) -> Bool {
    if event.end <= event.start { return event.start >= dayStart && event.start < nextDay }
    return event.start < nextDay && event.end > dayStart
  }

  /// The ordered events of each day of the period (a multi-day event is on every day it touches).
  public static func byDay(_ events: [CalendarEventItem], period: CalendarPeriod) -> [[CalendarEventItem]] {
    let ends = Array(period.days.dropFirst()) + [period.gridEnd]
    return zip(period.days, ends).map { start, next in
      ordered(events).filter { touches($0, dayStart: start, nextDay: next) }
    }
  }

  // MARK: Overflow

  /// What a cell with room for `capacity` rows draws: the events it shows and how many it leaves out ("+N"). When
  /// events do not fit, the last row is given to "+N", so the cell never exceeds its rows. A cell with room for one row
  /// shows its first event and counts the rest.
  public struct Cell: Equatable, Sendable {
    public let shown: [CalendarEventItem]
    public let overflow: Int
  }

  public static func cell(_ events: [CalendarEventItem], capacity: Int) -> Cell {
    guard capacity > 0 else { return Cell(shown: [], overflow: events.count) }
    if events.count <= capacity { return Cell(shown: events, overflow: 0) }
    let rows = max(1, capacity - 1)
    return Cell(shown: Array(events.prefix(rows)), overflow: events.count - rows)
  }

  // MARK: Overlap (day view)

  /// A timed event placed in a column of its overlap group: two events that overlap are side by side.
  public struct Lane: Equatable, Sendable {
    public let event: CalendarEventItem
    public let column: Int
    /// The columns of the group this event belongs to.
    public let columns: Int
  }

  /// Timed events of one day in columns. A group is a chain of events that overlap; each event takes the first free
  /// column, and the whole group shares its widest count.
  public static func lanes(_ events: [CalendarEventItem]) -> [Lane] {
    let timed = ordered(events.filter { !$0.allDay })
    var result: [Lane] = []
    var group: [(event: CalendarEventItem, column: Int)] = []
    var columnEnds: [Date] = []
    var groupEnd = Date.distantPast

    func flush() {
      let columns = max(1, columnEnds.count)
      result += group.map { Lane(event: $0.event, column: $0.column, columns: columns) }
      group = []
      columnEnds = []
    }

    for event in timed {
      if !group.isEmpty && event.start >= groupEnd { flush() }
      let column = columnEnds.firstIndex(where: { $0 <= event.start }) ?? columnEnds.count
      if column == columnEnds.count { columnEnds.append(event.end) } else { columnEnds[column] = event.end }
      group.append((event, column))
      groupEnd = group.count == 1 ? event.end : max(groupEnd, event.end)
    }
    flush()
    return result
  }

  // MARK: Next events (agenda, lock screen)

  /// The first `limit` events that have not ended, day by day: what began earlier and goes on is on today. Within a day
  /// the timed ones come first, the running ones before the next to start, and the all-day ones after them: there is
  /// room for few rows, and an all-day event later in the week must not take one from an appointment of today.
  public static func upcoming(_ events: [CalendarEventItem], now: Date, limit: Int, calendar: Calendar) -> [CalendarEventItem] {
    let today = calendar.startOfDay(for: now)
    let coming = ordered(events).filter { $0.end > now || ($0.end <= $0.start && $0.start >= now) }
    let days = Dictionary(grouping: coming) { max(calendar.startOfDay(for: $0.start), today) }
    let rows = days.keys.sorted().flatMap { day -> [CalendarEventItem] in
      let events = days[day] ?? []
      return events.filter { !$0.allDay } + events.filter(\.allDay)
    }
    return Array(rows.prefix(limit))
  }

  /// The first `limit` moments of today after `now` when a timed event starts or ends: what a list of the next events shows
  /// changes then, without another read.
  public static func boundaries(_ events: [CalendarEventItem], now: Date, calendar: Calendar, limit: Int) -> [Date] {
    let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now)) ?? now
    let moments = Set(events.filter { !$0.allDay }.flatMap { [$0.start, $0.end] }.filter { $0 > now && $0 < tomorrow })
    return Array(moments.sorted().prefix(limit))
  }
}
