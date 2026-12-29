import Foundation

/// The words of the weather, from the `native.weather.*` catalog.
public enum WeatherText {
  public static func home(preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("weather.home", [:], preferredLanguages: preferredLanguages)
  }

  public static func place(_ forecast: WeatherForecast, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    forecast.placeName ?? home(preferredLanguages: preferredLanguages)
  }

  /// Past this no reading is a temperature, in Celsius or in Fahrenheit.
  static let extreme = 200.0

  /// "7°", "−4°"; a dash when the source does not know it.
  public static func degrees(_ value: Double?) -> String {
    guard let value, value.magnitude <= extreme else { return WidgetFormatter.dash }
    let rounded = Int(value.rounded())
    return (rounded < 0 ? "\u{2212}" : "") + "\(abs(rounded))\u{00B0}"
  }

  public static func words(_ condition: WeatherCondition, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("weather.\(String(describing: condition))", [:], preferredLanguages: preferredLanguages)
  }

  public static func problem(_ problem: WeatherProblem, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("weather.\(problem == .signedOut ? "notPaired" : problem.rawValue)", [:], preferredLanguages: preferredLanguages)
  }

  /// "Weather updated at 12:30": the line of a calendar whose forecast is old.
  public static func updatedAt(
    _ date: Date, now: Date, calendar: Calendar, locale: Locale, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    stamp("weather.updatedAt", date, now: now, calendar: calendar, locale: locale, preferredLanguages: preferredLanguages)
  }

  /// "upd. at 12:30": the same beside a place's name.
  public static func updatedShort(
    _ date: Date, now: Date, calendar: Calendar, locale: Locale, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    stamp("weather.updatedShort", date, now: now, calendar: calendar, locale: locale, preferredLanguages: preferredLanguages)
  }

  private static func stamp(
    _ key: String, _ date: Date, now: Date, calendar: Calendar, locale: Locale, preferredLanguages: [String]
  ) -> String {
    let time = CalendarText.time(date, calendar: calendar, locale: locale)
    let day = calendar.isDate(date, inSameDayAs: now) ? "" : CalendarText.shortDate(date, calendar: calendar, locale: locale) + " "
    return NativeText.text(key, ["time": day + time], preferredLanguages: preferredLanguages)
  }
}
