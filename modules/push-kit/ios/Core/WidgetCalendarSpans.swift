import Foundation

// The month grid of a calendar source (planning#1728): each week's events as bars that cover the days they touch, and the
// forecast of each day. The `spans` leaf lays them out.

extension WidgetCalendarSource {
  /// The bars of the week that starts at `index` of the period's days: an event once, from the first day it touches to the
  /// last. What covers more than one day comes first, so its bar keeps the top lane; then the all-day events and the timed
  /// ones, as a day lists them.
  static func bars(_ snapshot: CalendarSnapshot, from index: Int, calendar: Calendar) -> [WidgetItem] {
    let days = snapshot.period.days
    let week = index..<min(index + 7, days.count)
    struct Run {
      let event: CalendarEventItem
      let from: Int
      let to: Int
      let opens: Bool
      let closes: Bool

      var long: Bool { to > from || !opens || !closes }
    }
    var seen = Set<String>()
    let events = CalendarLayout.ordered(week.flatMap { snapshot.byDay[$0] }.filter { seen.insert($0.key).inserted })
    let runs = events.compactMap { event -> Run? in
      let touched = week.filter { day in snapshot.byDay[day].contains { $0.key == event.key } }
      guard let first = touched.first, let last = touched.last else { return nil }
      let after = calendar.date(byAdding: .day, value: 1, to: days[last]) ?? days[last]
      return Run(event: event, from: first - index, to: last - index, opens: event.start >= days[first], closes: event.end <= after)
    }
    return (runs.filter(\.long) + runs.filter { !$0.long }).map {
      [
        "title": .text($0.event.title), "color": .color($0.event.colorHex), "from": .number(Double($0.from)), "to": .number(Double($0.to)),
        "opens": .flag($0.opens), "closes": .flag($0.closes),
      ]
    }
  }

  /// The forecast of each day still to come, by its date.
  static func sky(_ weather: WeatherForecast?, now: Date) -> [String: WeatherDay] {
    Dictionary((weather?.days(from: now) ?? []).map { ($0.date, $0) }, uniquingKeysWith: { first, _ in first })
  }

  /// What a day's column says: its date, its sky when there is a forecast, and its events.
  static func spoken(
    _ day: Date, sky: WeatherDay?, events: [CalendarEventItem], calendar: Calendar, locale: Locale, languages: [String]
  ) -> String {
    let weather = sky.flatMap { $0.condition == .unknown ? nil : WeatherText.words($0.condition, preferredLanguages: languages) }
    return ([CalendarText.longDay(day, calendar: calendar, locale: locale)] + [weather].compactMap { $0 } + events.map(\.title)).joined(separator: ", ")
  }
}
