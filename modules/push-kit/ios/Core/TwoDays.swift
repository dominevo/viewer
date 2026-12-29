import Foundation

// The "Today and tomorrow" widget (planning#1732): each day with its weather and its events. Everything a view writes is
// decided here; never more than two days.

/// An event in a day: a title that lasts the day, or an appointment with its hour.
public struct TwoDaysRow: Equatable, Sendable {
  /// nil for what lasts the whole day.
  public let time: String?
  public let title: String
  public let colorHex: String?
}

public struct TwoDaysHour: Equatable, Sendable {
  public let label: String
  public let icon: String?
  public let temperature: String
}

public struct TwoDaysDay: Equatable, Sendable {
  public let isToday: Bool
  /// "Today · Tue".
  public let name: String
  public let number: String
  /// The sky and the temperatures; each is nil when the source does not know it.
  public let icon: String?
  public let now: String?
  /// "2° / 9°".
  public let range: String?
  public let allDay: [TwoDaysRow]
  public let timed: [TwoDaysRow]
  public let hours: [TwoDaysHour]
  /// Said in place of the events when there is none: nothing scheduled, or why nothing could be read.
  public let empty: String?
  /// The events are the iPhone's alone: the hub's could not be read. nil when `empty` says it.
  public let unread: String?
  /// The day in the Calendar app.
  public let link: String
  public let spoken: String

  public struct Fitted: Equatable, Sendable {
    public let allDay: [TwoDaysRow]
    public let timed: [TwoDaysRow]
    /// How many are left out.
    public let more: Int
  }

  /// `most`: the rows a size draws at most. `lines`: the rows there is room for; `counted`: the same with the count under
  /// them. The all-day titles keep one row, and more only where the appointments leave them free.
  public func fitted(most: Int, lines: Int, counted: Int) -> Fitted {
    let total = allDay.count + timed.count
    let rows = total <= min(most, lines) ? total : max(0, min(most, counted))
    let days = min(allDay.count, max(min(1, rows), rows - timed.count))
    let hours = min(timed.count, rows - days)
    return Fitted(allDay: Array(allDay.prefix(days)), timed: Array(timed.prefix(hours)), more: total - days - hours)
  }
}

public struct TwoDaysFace: Equatable, Sendable {
  static let hourStep = 3
  static let hoursShown = 4
  static let firstHourTomorrow = 9

  /// Today, then tomorrow.
  public let days: [TwoDaysDay]
  /// The age of events, or of a forecast, that could not be read again.
  public let note: String?

  /// `snapshots`: the day view of today and of tomorrow, in this order (`CalendarSize.small` has a day view, large has not).
  public static func make(
    snapshots: [CalendarSnapshot], weather: WeatherForecast?, now: Date, calendar: Calendar, locale: Locale,
    languages: [String] = Locale.preferredLanguages
  ) -> TwoDaysFace {
    let days = snapshots.prefix(2).enumerated().map { index, snapshot in
      day(snapshot, isToday: index == 0, weather: weather, now: now, calendar: calendar, locale: locale, languages: languages)
    }
    let stale = snapshots.prefix(2).lazy.compactMap { snapshot -> String? in
      guard case .updatedAt = snapshot.banner else { return nil }
      return CalendarText.banner(snapshot.banner, calendar: calendar, locale: locale, preferredLanguages: languages)
    }.first
    let aged = weather.flatMap { old in
      old.isOld(at: now) && days.contains { $0.icon != nil }
        ? WeatherText.updatedAt(old.fetchedAt, now: now, calendar: calendar, locale: locale, preferredLanguages: languages) : nil
    }
    // The events' own word comes before the forecast's.
    return TwoDaysFace(days: days, note: stale ?? (days.first?.unread == nil ? aged : nil))
  }

  private static func day(
    _ snapshot: CalendarSnapshot, isToday: Bool, weather: WeatherForecast?, now: Date, calendar: Calendar, locale: Locale, languages: [String]
  ) -> TwoDaysDay {
    let start = snapshot.period.focusStart
    let end = snapshot.period.focusEnd
    let events = (snapshot.byDay.first ?? []).filter { !isToday || $0.allDay || $0.end > now || $0.start >= now }
    // What began on another day has no hour to write on this one.
    let whole = { (event: CalendarEventItem) in event.allDay || event.start < start }
    let allDay = events.filter(whole).map { TwoDaysRow(time: nil, title: $0.title, colorHex: $0.colorHex) }
    let timed = events.filter { !whole($0) }.map {
      TwoDaysRow(time: CalendarText.time($0.start, calendar: calendar, locale: locale), title: $0.title, colorHex: $0.colorHex)
    }
    let forecast = weather?.days.first { $0.date == WeatherForecast.key(start, calendar: calendar) }
    let reading = isToday ? weather?.reading(at: now) : nil
    let icon = reading.flatMap { $0.condition.icon(isDay: $0.isDay) } ?? forecast?.condition.icon()
    let range = forecast.flatMap { $0.low == nil && $0.high == nil ? nil : "\(WeatherText.degrees($0.low)) / \(WeatherText.degrees($0.high))" }
    let name = isToday ? CalendarText.today(preferredLanguages: languages) : CalendarText.tomorrow(preferredLanguages: languages)
    let empty =
      events.isEmpty
      ? unpaired(snapshot, calendar: calendar, locale: locale, languages: languages)
        ?? (snapshot.hubUnread ? CalendarText.unread(preferredLanguages: languages) : CalendarText.empty(preferredLanguages: languages)) : nil
    let unread = snapshot.hubUnread && !events.isEmpty ? CalendarText.unreadShort(preferredLanguages: languages) : nil
    let sky = (reading?.condition ?? forecast?.condition).flatMap { $0 == .unknown ? nil : WeatherText.words($0, preferredLanguages: languages) }
    let current = reading?.temperature.map(WeatherText.degrees)
    let said =
      [name, CalendarText.longDay(start, calendar: calendar, locale: locale), sky, current, range, empty, unread].compactMap { $0 }
      + allDay.map(\.title) + timed.map { "\($0.time ?? "") \($0.title)" }
    return TwoDaysDay(
      isToday: isToday, name: "\(name) \u{00B7} \(CalendarText.weekdayWord(start, calendar: calendar, locale: locale))",
      number: String(calendar.component(.day, from: start)), icon: icon, now: current, range: range, allDay: allDay, timed: timed,
      hours: weather.map { hours($0, from: isToday ? now : nil, start: start, end: end, locale: locale) } ?? [], empty: empty, unread: unread,
      link: WidgetDeepLink.dayTarget(start, calendar: calendar), spoken: said.joined(separator: ", "))
  }

  /// Why the calendars gave nothing at all: the app is not connected, or none is chosen.
  private static func unpaired(_ snapshot: CalendarSnapshot, calendar: Calendar, locale: Locale, languages: [String]) -> String? {
    switch snapshot.banner {
    case .notPaired, .chooseCalendars: return CalendarText.banner(snapshot.banner, calendar: calendar, locale: locale, preferredLanguages: languages)
    case .none, .updatedAt: return nil
    }
  }

  /// One hour in three on the place's clock: the next ones from `from` on (into the night), or the day's own from nine.
  private static func hours(_ weather: WeatherForecast, from: Date?, start: Date, end: Date, locale: Locale) -> [TwoDaysHour] {
    let clock = weather.clock
    return weather.hours.filter { hour in
      let on = clock.component(.hour, from: hour.start)
      guard on % hourStep == 0 else { return false }
      if let from { return hour.start > from }
      return hour.start >= start && hour.start < end && on >= firstHourTomorrow
    }.prefix(hoursShown).map { hour in
      TwoDaysHour(
        label: CalendarText.hour(hour.start, calendar: clock, locale: locale), icon: hour.condition.icon(isDay: hour.isDay),
        temperature: WeatherText.degrees(hour.temperature))
    }
  }
}
