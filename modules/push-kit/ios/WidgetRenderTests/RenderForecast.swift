import Foundation

@testable import PushKitCore

/// Invented weather for the pictures: a Tuesday, 15 December 2026, 11:00 in Rome, as the hub writes it.
enum RenderForecast {
  static let now = ISO8601DateFormatter().date(from: "2026-12-15T10:00:00Z")!

  private static let days: [(String, Double, Double)] = [
    ("clear", 9, 7), ("partly-cloudy", 7, 4), ("rain", 8, 2), ("rain", 9, 0), ("cloudy", 10, 3), ("partly-cloudy", 8, 2), ("clear", 7, 1),
    ("clear", 6, -1), ("cloudy", 6, 0), ("partly-cloudy", 7, 1), ("clear", 8, 1), ("cloudy", 7, 2), ("rain", 7, 3), ("cloudy", 6, 2),
    ("partly-cloudy", 6, 1), ("clear", 5, -2),
  ]
  private static let hours: [(String, Bool, Double)] = [
    ("cloudy", true, 7), ("cloudy", true, 7), ("partly-cloudy", true, 8), ("partly-cloudy", true, 9), ("rain", true, 8), ("cloudy", true, 8),
    ("rain", false, 7), ("cloudy", false, 7), ("partly-cloudy", false, 6), ("clear", false, 5), ("clear", false, 5), ("clear", false, 4),
    ("snow", false, 1), ("thunderstorm", false, 3),
  ]

  static func forecast(
    name: String? = nil, condition: String = "cloudy", isDay: Bool = true, temperature: Double? = 7, today: (String, Double?, Double?)? = nil,
    hours: [(String, Bool, Double)]? = nil, days: [(String, Double, Double)]? = nil
  ) -> WeatherForecast {
    let at = now.timeIntervalSince1970 * 1000
    var daily: [[String: Any]] = (days ?? Self.days).enumerated().map { index, day in
      ["date": String(format: "2026-12-%02d", 15 + index), "condition": day.0, "temperatureMax": day.1, "temperatureMin": day.2]
    }
    if let today, !daily.isEmpty {
      daily[0]["condition"] = today.0
      daily[0]["temperatureMax"] = today.1 ?? NSNull()
      daily[0]["temperatureMin"] = today.2 ?? NSNull()
    }
    return WeatherWire.forecast(raw: [
      "place": ["id": name == nil ? "home" : "lake", "name": name ?? NSNull(), "timeZone": "Europe/Rome"] as [String: Any], "fetchedAtMs": at,
      "forecast": [
        "current": ["atMs": at, "condition": condition, "isDay": isDay, "temperature": temperature ?? NSNull()] as [String: Any],
        "hourly": (hours ?? Self.hours).enumerated().map { index, hour -> [String: Any] in
          ["startMs": at + Double(index) * 3_600_000, "condition": hour.0, "isDay": hour.1, "temperature": hour.2]
        },
        "daily": daily,
      ] as [String: Any],
    ])!
  }
}
