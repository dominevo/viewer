import Foundation

@testable import PushKitCore

/// Invented forecasts: a Tuesday, 15 December 2026, 11:00 in Rome.
enum WeatherFixture {
  static let now = ISO8601DateFormatter().date(from: "2026-12-15T10:00:00Z")!

  typealias Day = (String, String, Double?, Double?)
  /// Hours from `now`, condition, by day, temperature.
  typealias Hour = (Int, String, Bool, Double?)

  static let days: [Day] = [
    ("2026-12-15", "rain", 9, 7), ("2026-12-16", "rain", 7, 4), ("2026-12-17", "partly-cloudy", 8, 2), ("2026-12-18", "clear", 9, 0),
    ("2026-12-19", "cloudy", 10, 3), ("2026-12-20", "partly-cloudy", 8, 2), ("2026-12-21", "clear", 7, 1), ("2026-12-22", "clear", 6, -1),
    ("2026-12-23", "cloudy", 6, 0), ("2026-12-24", "partly-cloudy", 7, 1), ("2026-12-25", "clear", 8, 1), ("2026-12-26", "cloudy", 7, 2),
    ("2026-12-27", "rain", 7, 3), ("2026-12-28", "cloudy", 6, 2), ("2026-12-29", "partly-cloudy", 6, 1), ("2026-12-30", "clear", 5, -2),
  ]

  static let hours: [Hour] = [
    (0, "cloudy", true, 7), (1, "cloudy", true, 7), (2, "partly-cloudy", true, 8), (3, "partly-cloudy", true, 9), (4, "rain", true, 8),
    (5, "cloudy", true, 8), (6, "rain", false, 7), (7, "cloudy", false, 7), (8, "clear", false, 6), (9, "clear", false, 5),
  ]

  static func answer(
    place: String = "home", name: String? = nil, condition: String = "cloudy", isDay: Bool = true, temperature: Double? = 7,
    days: [Day] = days, hours: [Hour] = hours
  ) -> [String: Any] {
    func ms(_ hour: Int) -> Int { Int(now.timeIntervalSince1970 * 1000) + hour * 3_600_000 }
    func value(_ number: Any?) -> Any { number ?? NSNull() }
    return [
      "state": "ready",
      "place": [
        "id": place, "kind": place == "home" ? "home" : "saved", "owner": "house", "name": value(name), "region": NSNull(), "country": NSNull(),
        "timeZone": "Europe/Rome", "hasPosition": true,
      ],
      "source": ["id": "x:y", "name": "Example", "credit": ["text": "Example weather", "shortText": "Example", "url": "https://example.com"]],
      "fetchedAtMs": ms(0), "ageMs": 0, "refreshFailure": NSNull(), "waitsForTurnUntilMs": NSNull(), "expired": false,
      "forecast": [
        "current": ["atMs": ms(0), "condition": condition, "isDay": isDay, "temperature": value(temperature)],
        "hourly": hours.map { ["startMs": ms($0.0), "condition": $0.1, "isDay": $0.2, "temperature": value($0.3)] },
        "daily": days.map { ["date": $0.0, "condition": $0.1, "temperatureMax": value($0.2), "temperatureMin": value($0.3)] },
        "alerts": NSNull(),
      ],
      "nextPrecipitation": ["state": "unknown"],
    ]
  }

  static func forecast(
    name: String? = nil, condition: String = "cloudy", isDay: Bool = true, temperature: Double? = 7, days: [Day] = days, hours: [Hour] = hours
  ) -> WeatherForecast {
    let raw = answer(place: name == nil ? "home" : "lake", name: name, condition: condition, isDay: isDay, temperature: temperature, days: days, hours: hours)
    return WeatherWire.forecast(raw: raw)!
  }
}
