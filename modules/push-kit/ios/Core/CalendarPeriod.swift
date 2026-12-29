import Foundation

/// One period a calendar view draws: the span its header names (`focus`) and the whole days it paints (`days`). For a
/// month the days are whole weeks, so the grid has its leading and trailing days of the neighbouring months.
public struct CalendarPeriod: Equatable, Sendable {
  public let kind: CalendarViewKind
  /// Periods from the current one (-1 previous, +1 next). Agenda steps seven days, the others one day, week or month.
  public let offset: Int
  public let focusStart: Date
  /// Exclusive.
  public let focusEnd: Date
  /// Local midnights of every day drawn, in order.
  public let days: [Date]

  public var gridStart: Date { days[0] }
  /// Exclusive: local midnight after the last day drawn.
  public let gridEnd: Date

  /// The span the events are read for (`[gridStart, gridEnd)`).
  public var range: DateInterval { DateInterval(start: gridStart, end: gridEnd) }

  /// The hub takes at most this many days in one call (`calendars.listEvents`).
  public static let maxFetchDays = 62

  /// Names this fetch range in the cache.
  public var rangeKey: String { "\(Int(gridStart.timeIntervalSince1970))-\(Int(gridEnd.timeIntervalSince1970))" }
}

extension Calendar {
  /// The Gregorian calendar on this one's clock: a date the hub reads or writes is Gregorian, whatever calendar the phone
  /// counts its years in.
  var gregorian: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return calendar
  }
}

public enum CalendarPeriods {
  /// A calendar whose first weekday is the configured one.
  public static func calendar(base: Calendar, firstWeekday: CalendarFirstWeekday, locale: Locale) -> Calendar {
    var calendar = base
    calendar.locale = locale
    calendar.firstWeekday = firstWeekday.value(locale: locale)
    return calendar
  }

  public static func period(kind: CalendarViewKind, now: Date, offset: Int, calendar: Calendar) -> CalendarPeriod {
    let today = calendar.startOfDay(for: now)
    switch kind {
    case .day:
      let day = shift(today, days: offset, calendar)
      return build(kind, offset, focus: day, count: 1, grid: day, gridCount: 1, calendar)
    case .agenda:
      let start = shift(today, days: offset * 7, calendar)
      return build(kind, offset, focus: start, count: 7, grid: start, gridCount: 7, calendar)
    case .week:
      let start = shift(weekStart(of: today, calendar), days: offset * 7, calendar)
      return build(kind, offset, focus: start, count: 7, grid: start, gridCount: 7, calendar)
    case .month:
      let first = monthStart(of: today, calendar)
      let month = calendar.date(byAdding: .month, value: offset, to: first).map { calendar.startOfDay(for: $0) } ?? first
      let next = calendar.date(byAdding: .month, value: 1, to: month).map { calendar.startOfDay(for: $0) } ?? month
      let focusDays = calendar.dateComponents([.day], from: month, to: next).day ?? 30
      let gridStart = weekStart(of: month, calendar)
      let lastDay = shift(next, days: -1, calendar)
      let gridEnd = shift(weekStart(of: lastDay, calendar), days: 7, calendar)
      let gridDays = calendar.dateComponents([.day], from: gridStart, to: gridEnd).day ?? 35
      return build(kind, offset, focus: month, count: focusDays, grid: gridStart, gridCount: gridDays, calendar)
    }
  }

  /// The periods the widget keeps ready: the previous one, the current one and the next one, so a tap on an arrow
  /// draws from the cache.
  public static func prefetch(kind: CalendarViewKind, now: Date, offset: Int, calendar: Calendar) -> [CalendarPeriod] {
    [-1, 0, 1].map { period(kind: kind, now: now, offset: offset + $0, calendar: calendar) }
  }

  /// How many periods on each side of the shown one the regular refresh keeps ready.
  public static let readAheadRadius = 3

  /// The periods around the shown one (itself included), nearest first, capped so a few widgets still fit the cache
  /// (`CalendarCacheFile.maxRanges`): the radius is cut down until the periods are at most half of it.
  public static func readAhead(kind: CalendarViewKind, now: Date, offset: Int, calendar: Calendar, radius: Int = readAheadRadius)
    -> [CalendarPeriod]
  {
    let room = max(0, (CalendarCacheFile.maxRanges / 2 - 1) / 2)
    let reach = min(max(radius, 0), room)
    let steps = [0] + (1...max(reach, 1)).flatMap { [-$0, $0] }.prefix(2 * reach)
    return steps.map { period(kind: kind, now: now, offset: offset + $0, calendar: calendar) }
  }

  /// The header: "dicembre 2026" for a month, "14 – 20 dic" for a week or an agenda, "sabato 19 dicembre" for a day.
  public static func title(_ period: CalendarPeriod, calendar: Calendar, locale: Locale) -> String {
    func format(_ template: String, _ date: Date) -> String {
      let formatter = DateFormatter()
      formatter.locale = locale
      formatter.calendar = calendar
      formatter.timeZone = calendar.timeZone
      formatter.setLocalizedDateFormatFromTemplate(template)
      return formatter.string(from: date)
    }
    switch period.kind {
    case .day:
      return format("EEEEddMMMM", period.focusStart)
    case .month:
      let text = format("MMMMyyyy", period.focusStart)
      return text.prefix(1).uppercased() + text.dropFirst()
    case .week, .agenda:
      let last = calendar.date(byAdding: .day, value: -1, to: period.focusEnd) ?? period.focusEnd
      let sameMonth = calendar.isDate(period.focusStart, equalTo: last, toGranularity: .month)
      let from = sameMonth ? format("d", period.focusStart) : format("dMMM", period.focusStart)
      return "\(from) – \(format("dMMM", last))"
    }
  }

  // MARK: Internals

  private static func build(
    _ kind: CalendarViewKind, _ offset: Int, focus: Date, count: Int, grid: Date, gridCount: Int, _ calendar: Calendar
  ) -> CalendarPeriod {
    let days = (0..<gridCount).map { shift(grid, days: $0, calendar) }
    return CalendarPeriod(
      kind: kind, offset: offset, focusStart: focus, focusEnd: shift(focus, days: count, calendar), days: days,
      gridEnd: shift(grid, days: gridCount, calendar))
  }

  /// `days` calendar days later, at local midnight (a day with a DST change is 23 or 25 hours, never skipped).
  static func shift(_ date: Date, days: Int, _ calendar: Calendar) -> Date {
    calendar.startOfDay(for: calendar.date(byAdding: .day, value: days, to: date) ?? date)
  }

  private static func weekStart(of date: Date, _ calendar: Calendar) -> Date {
    let weekday = calendar.component(.weekday, from: date)
    let back = (weekday - calendar.firstWeekday + 7) % 7
    return shift(date, days: -back, calendar)
  }

  private static func monthStart(of date: Date, _ calendar: Calendar) -> Date {
    let parts = calendar.dateComponents([.year, .month], from: date)
    return calendar.date(from: parts).map { calendar.startOfDay(for: $0) } ?? date
  }
}
