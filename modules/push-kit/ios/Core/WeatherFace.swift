import Foundation

// The weather widget (planning#1733): everything its three sizes write, decided here so the view only paints it.

/// The background: the sky as it is now at the place.
public enum WeatherSky: Equatable, Sendable {
  case clear, clouds, night

  static func of(_ reading: WeatherReadingNow?) -> WeatherSky {
    guard let reading else { return .clouds }
    if !reading.isDay { return .night }
    switch reading.condition {
    case .clear, .mostlyClear, .partlyCloudy: return .clear
    default: return .clouds
    }
  }
}

/// A day's range on the scale the days shown share, 0 the coldest and 1 the warmest.
public struct WeatherBar: Equatable, Sendable {
  public let from: Double
  public let to: Double
}

public struct WeatherFaceHour: Equatable, Sendable {
  public let label: String
  public let icon: String?
  public let temperature: String
}

public struct WeatherFaceDay: Equatable, Sendable {
  /// "Today", then the short weekday.
  public let name: String
  public let icon: String?
  public let low: String
  public let high: String
  /// nil when one end of the range is not known.
  public let bar: WeatherBar?
}

public struct WeatherFace: Equatable, Sendable {
  static let hoursShown = 6
  static let daysShown = 5

  public let place: String
  public let sky: WeatherSky
  public let temperature: String
  public let icon: String?
  public let words: String
  /// "↑ 9° ↓ 7°"; nil when today's range is not known at all.
  public let highLow: String?
  public let hours: [WeatherFaceHour]
  public let days: [WeatherFaceDay]
  /// The age of a forecast that could not be read again.
  public let note: String?
  /// Why there is nothing else to show.
  public let problem: String?
  public let spoken: String

  /// `placeName`: the name of the place chosen, for when there is no forecast to take it from; nil for the home.
  public static func make(
    _ reading: WeatherReading, placeName: String?, now: Date, locale: Locale, languages: [String] = Locale.preferredLanguages
  ) -> WeatherFace {
    switch reading {
    case .problem(let why):
      let place = placeName ?? WeatherText.home(preferredLanguages: languages)
      let problem = WeatherText.problem(why, preferredLanguages: languages)
      return WeatherFace(
        place: place, sky: .clouds, temperature: "", icon: nil, words: "", highLow: nil, hours: [], days: [], note: nil, problem: problem,
        spoken: "\(place), \(problem)")
    case .forecast(let forecast): return make(forecast, now: now, locale: locale, languages: languages)
    }
  }

  private static func make(_ forecast: WeatherForecast, now: Date, locale: Locale, languages: [String]) -> WeatherFace {
    let clock = forecast.clock
    let reading = forecast.reading(at: now)
    let days = Array(forecast.days(from: now).prefix(daysShown))
    let today = days.first.flatMap { $0.date == forecast.dateKey(now) ? $0 : nil }
    let place = WeatherText.place(forecast, preferredLanguages: languages)
    let temperature = WeatherText.degrees(reading?.temperature)
    let words = WeatherText.words(reading?.condition ?? .unknown, preferredLanguages: languages)
    let highLow = today.flatMap { day in
      day.high == nil && day.low == nil ? nil : "\u{2191} \(WeatherText.degrees(day.high)) \u{2193} \(WeatherText.degrees(day.low))"
    }
    let note = forecast.isOld(at: now) ? WeatherText.updatedShort(forecast.fetchedAt, now: now, calendar: clock, locale: locale, preferredLanguages: languages) : nil
    return WeatherFace(
      place: place, sky: .of(reading), temperature: temperature, icon: reading.flatMap { $0.condition.icon(isDay: $0.isDay) }, words: words,
      highLow: highLow,
      hours: forecast.hours(from: now).prefix(hoursShown).map {
        WeatherFaceHour(
          label: String(format: "%02d", clock.component(.hour, from: $0.start)), icon: $0.condition.icon(isDay: $0.isDay),
          temperature: WeatherText.degrees($0.temperature))
      },
      days: rows(days, today: today?.date, clock: clock, locale: locale, languages: languages), note: note, problem: nil,
      spoken: [place, temperature, words, highLow, note].compactMap { $0 }.joined(separator: ", "))
  }

  private static func rows(_ days: [WeatherDay], today: String?, clock: Calendar, locale: Locale, languages: [String]) -> [WeatherFaceDay] {
    let ranges = days.compactMap { day in day.low.flatMap { low in day.high.map { (low: low, high: $0) } } }
    let coldest = ranges.map(\.low).min() ?? 0
    let span = (ranges.map(\.high).max() ?? 0) - coldest
    func bar(_ day: WeatherDay) -> WeatherBar? {
      guard let low = day.low, let high = day.high else { return nil }
      return span > 0 ? WeatherBar(from: (low - coldest) / span, to: (high - coldest) / span) : WeatherBar(from: 0, to: 1)
    }
    return days.map { day in
      WeatherFaceDay(
        name: day.date == today ? CalendarText.today(preferredLanguages: languages) : weekday(day.date, clock: clock, locale: locale),
        icon: day.condition.icon(), low: WeatherText.degrees(day.low), high: WeatherText.degrees(day.high), bar: bar(day))
    }
  }

  private static func weekday(_ key: String, clock: Calendar, locale: Locale) -> String {
    let parts = key.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3, let date = clock.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: 12)) else {
      return WidgetFormatter.dash
    }
    return CalendarText.weekdayWord(date, calendar: clock, locale: locale)
  }

  /// `from`, then the hours after it: the widget turns with the clock from one read.
  public static func moments(from: Date, count: Int) -> [Date] {
    let hour: TimeInterval = 3600
    let next = (from.timeIntervalSince1970 / hour).rounded(.down) * hour + hour
    return [from] + (0..<max(count - 1, 0)).map { Date(timeIntervalSince1970: next + Double($0) * hour) }
  }
}
