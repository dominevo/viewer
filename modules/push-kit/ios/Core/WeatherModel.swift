import Foundation

// The forecast of the hub's weather capability, as the calendar and the weather widgets draw it (planning#1728, #1732,
// #1733). Every value the source does not know is nil, never zero.

/// The sky, in the hub's words. A word of a newer hub is `unknown`: it has no icon and says it is not available.
public enum WeatherCondition: String, Decodable, CaseIterable, Sendable {
  case clear
  case mostlyClear = "mostly-clear"
  case partlyCloudy = "partly-cloudy"
  case cloudy, fog, haze, drizzle
  case lightRain = "light-rain"
  case rain
  case heavyRain = "heavy-rain"
  case rainShowers = "rain-showers"
  case freezingRain = "freezing-rain"
  case sleet
  case lightSnow = "light-snow"
  case snow
  case heavySnow = "heavy-snow"
  case snowShowers = "snow-showers"
  case hail, thunderstorm, windy, unknown

  public init(from decoder: Decoder) throws {
    self = Self(rawValue: try decoder.singleValueContainer().decode(String.self)) ?? .unknown
  }

  /// The catalogue icon, as the Calendar app's weather page picks it; an overcast sky is one full cloud, as drawn.
  public func icon(isDay: Bool = true) -> String? {
    switch self {
    case .clear: return isDay ? "sun" : "moon"
    case .mostlyClear, .partlyCloudy: return isDay ? "cloud-sun" : "cloud-moon"
    case .cloudy: return "cloud"
    case .fog, .haze: return "cloud-fog"
    case .drizzle: return "cloud-drizzle"
    case .lightRain, .rain: return "cloud-rain"
    case .heavyRain: return "cloud-rain-wind"
    case .rainShowers: return isDay ? "cloud-sun-rain" : "cloud-moon-rain"
    case .freezingRain, .sleet, .hail: return "cloud-hail"
    case .lightSnow, .snowShowers: return "cloud-snow"
    case .snow, .heavySnow: return "snowflake"
    case .thunderstorm: return "cloud-lightning"
    case .windy: return "wind"
    case .unknown: return nil
    }
  }
}

/// The sky at one moment.
public struct WeatherReadingNow: Equatable, Sendable {
  public let condition: WeatherCondition
  public let isDay: Bool
  public let temperature: Double?
}

public struct WeatherHour: Equatable, Sendable {
  public let start: Date
  public let condition: WeatherCondition
  public let isDay: Bool
  public let temperature: Double?
}

public struct WeatherDay: Equatable, Sendable {
  /// `YYYY-MM-DD` at the place.
  public let date: String
  public let condition: WeatherCondition
  public let high: Double?
  public let low: Double?
}

public struct WeatherForecast: Equatable, Sendable {
  /// The hub's own limit: an older forecast is shown with its age.
  public static let believed: TimeInterval = 6 * 3600
  /// How long the current reading stands for now; the running hour answers after that.
  static let currentFor: TimeInterval = 90 * 60

  public let placeId: String
  /// nil for the home: the widget writes its own word.
  public let placeName: String?
  public let timeZone: String?
  public let fetchedAt: Date
  let current: (at: Date, reading: WeatherReadingNow)?
  public let hours: [WeatherHour]
  public let days: [WeatherDay]

  public static func == (a: WeatherForecast, b: WeatherForecast) -> Bool {
    a.placeId == b.placeId && a.placeName == b.placeName && a.timeZone == b.timeZone && a.fetchedAt == b.fetchedAt
      && a.current?.at == b.current?.at && a.current?.reading == b.current?.reading && a.hours == b.hours && a.days == b.days
  }

  /// The place's own clock: its dates and hours are written on it.
  public var clock: Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    return calendar
  }

  /// The date of `moment` at the place.
  public func dateKey(_ moment: Date) -> String { Self.key(moment, calendar: clock) }

  /// `YYYY-MM-DD` of `moment` on a clock, as the hub writes its dates.
  public static func key(_ moment: Date, calendar: Calendar) -> String {
    let parts = calendar.gregorian.dateComponents([.year, .month, .day], from: moment)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  /// The days from today at the place.
  public func days(from now: Date) -> [WeatherDay] {
    let today = dateKey(now)
    return days.filter { $0.date >= today }
  }

  /// The hours from the one running now.
  public func hours(from now: Date) -> [WeatherHour] { hours.filter { $0.start.addingTimeInterval(3600) > now } }

  /// The sky now: the current reading while it is recent, then the running hour; nil when neither is known.
  public func reading(at now: Date) -> WeatherReadingNow? {
    if let current, abs(now.timeIntervalSince(current.at)) < Self.currentFor { return current.reading }
    guard let hour = hours(from: now).first, hour.start <= now else { return nil }
    return WeatherReadingNow(condition: hour.condition, isDay: hour.isDay, temperature: hour.temperature)
  }

  public func isOld(at now: Date) -> Bool { now.timeIntervalSince(fetchedAt) >= Self.believed }
}

/// A place the person may pick.
public struct WeatherPlaceInfo: Equatable, Sendable {
  /// The place everybody has, and the one the Calendar app starts from.
  public static let homeId = "home"

  public let id: String
  /// nil for the home.
  public let name: String?
}

/// Why there is no forecast at all. A widget says it; none of them is "no weather".
public enum WeatherProblem: String, Equatable, Sendable, CaseIterable {
  /// No usable credential for this server.
  case signedOut
  /// The person this widget belongs to may not read the weather.
  case notAllowed
  /// The hub is older than this read.
  case oldHub
  case homeNotSet, placeRemoved, homeUnread, noForecast, noAnswer
}

public enum WeatherReading: Equatable, Sendable {
  /// The forecast, current or the last one read: its own dates tell.
  case forecast(WeatherForecast)
  case problem(WeatherProblem)

  public var forecast: WeatherForecast? {
    if case .forecast(let forecast) = self { return forecast }
    return nil
  }
}
