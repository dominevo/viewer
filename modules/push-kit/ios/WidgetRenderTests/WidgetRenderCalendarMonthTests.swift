import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The month widget drawn with the real SwiftUI host (planning#1728): bars that cross days and weeks, the forecast at the right
// edge of a cell, no event, one, four and more than fit, long titles, no forecast; light and dark, on a current phone and the
// smallest one. Invented events and weather. Skipped unless `WIDGET_RENDER_OUT` names a directory.

private struct MonthFrame: View {
  let draw: WidgetDraw
  let size: CGSize
  let scheme: ColorScheme
  let fill: PaletteColor?

  var body: some View {
    WidgetDrawView(draw: draw)
      .padding(12)
      .frame(width: size.width, height: size.height)
      .background(fill?.swiftUI ?? (scheme == .dark ? Color(white: 0.11) : Color(white: 0.97)), in: RoundedRectangle(cornerRadius: 24, style: .continuous))
      .padding(10)
      .background(scheme == .dark ? Color.black : Color(white: 0.86))
      .environment(\.colorScheme, scheme)
  }
}

private enum Colour {
  static let pink = "#D6457B", blue = "#3B6FD6", green = "#2E9E6B"
}

@Suite("Calendar month render")
struct WidgetRenderCalendarMonthTests {
  private static let calendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Rome")!
    calendar.firstWeekday = 2
    return calendar
  }()

  /// An event of December 2026: all-day from one date to another (32 is 1 January), or at an hour of the first.
  private static func event(_ title: String, _ from: Int, _ to: Int? = nil, at hour: Int? = nil, colour: String) -> CalendarEventItem {
    func date(_ day: Int, _ hour: Int = 0) -> Date { calendar.date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour))! }
    return CalendarEventItem(
      id: "\(title)\(from)", calendarId: "c", source: .hub, title: title, start: date(from, hour ?? 0),
      end: hour.map { date(from, $0 + 1) } ?? date((to ?? from) + 1), allDay: hour == nil, colorHex: colour)
  }

  private static let drawn = [
    event("Palestra", 1, at: 18, colour: Colour.pink), event("Dentista", 2, at: 9, colour: Colour.pink), event("Riunione", 2, at: 15, colour: Colour.blue),
    event("Carta", 3, colour: Colour.green), event("Cena", 3, at: 20, colour: Colour.pink), event("Weekend al lago", 5, 6, colour: Colour.blue),
    event("Palestra", 7, at: 18, colour: Colour.pink), event("Umido", 9, colour: Colour.green), event("Corso", 9, at: 17, colour: Colour.blue),
    event("Spesa", 9, at: 19, colour: Colour.pink), event("Tagliando", 10, at: 9, colour: Colour.blue), event("Mercatino", 12, at: 10, colour: Colour.pink),
    event("Fiera a Milano", 14, 18, colour: Colour.blue), event("Compleanno", 14, colour: Colour.pink), event("Plastica", 16, colour: Colour.green),
    event("Calcetto", 16, at: 20, colour: Colour.pink), event("Colloquio", 16, at: 17, colour: Colour.blue), event("Yoga", 17, at: 19, colour: Colour.pink),
    event("Pizza", 18, at: 20, colour: Colour.pink), event("Umido", 19, colour: Colour.green), event("Carta", 21, colour: Colour.green),
    event("Vacanze di Natale", 23, 34, colour: Colour.pink), event("Vigilia", 24, at: 20, colour: Colour.blue), event("Pranzo", 25, at: 13, colour: Colour.blue),
    event("Umido", 30, colour: Colour.green), event("Cenone", 31, at: 20, colour: Colour.blue),
  ]

  private static let busy =
    drawn + (1...31).map { event("Turno di mattina in magazzino \($0)", $0, at: 6, colour: Colour.blue) }
    + (8...12).map { event("Riunione di coordinamento", $0, at: 11, colour: Colour.green) }
    + [event("Trasferta lunga con tappe e rientro", 2, 11, colour: Colour.green), event("Ospiti", 10, 13, colour: Colour.pink)]

  /// Eight a day in one week: more events than any row draws, up to its Sunday.
  private static let crowdedWeek = drawn + (7...13).flatMap { day in (0..<8).map { event("Turno \($0 + 1)", day, at: 8 + $0, colour: Colour.blue) } }

  private static let august = [
    CalendarEventItem(
      id: "sea", calendarId: "c", source: .hub, title: "Mare", start: calendar.date(from: DateComponents(year: 2026, month: 8, day: 8))!,
      end: calendar.date(from: DateComponents(year: 2026, month: 8, day: 20))!, allDay: true, colorHex: Colour.blue)
  ] + [4, 11, 11, 31].enumerated().map { index, day in
    let start = calendar.date(from: DateComponents(year: 2026, month: 8, day: day, hour: 9 + index))!
    return CalendarEventItem(
      id: "a\(index)", calendarId: "c", source: .hub, title: "Palestra", start: start, end: start.addingTimeInterval(3600), allDay: false, colorHex: Colour.pink)
  }

  @Test("the month widget renders to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let sky = RenderForecast.forecast()
    let now = RenderForecast.now
    let cases: [(String, [CalendarEventItem], WeatherForecast?, Date, CalendarTint?)] = [
      ("drawing", Self.drawn, sky, now, nil), ("no-events", [], sky, now, nil), ("one", [Self.drawn[0]], sky, now, nil),
      ("busy", Self.busy, sky, now, nil), ("no-forecast", Self.drawn, nil, now, nil),
      ("crowded-week", Self.crowdedWeek, sky, now, nil), ("unread", [], sky, now, nil),
      ("old-forecast", Self.drawn, sky, now.addingTimeInterval(8 * 3600), nil), ("tinted", Self.drawn, sky, now, .info),
      ("six-weeks", Self.august, nil, Self.calendar.date(from: DateComponents(year: 2026, month: 8, day: 12, hour: 11))!, nil),
    ]
    let locale = Locale(identifier: "it_IT")
    for (name, events, weather, now, tint) in cases {
      let options = WidgetCalendarOptions(view: .month, hub: ["c"], background: tint)
      let period = CalendarPeriods.period(kind: .month, now: now, offset: 0, calendar: Self.calendar)
      let load = CalendarLoad(calendars: [], reads: [period.rangeKey: name == "unread" ? .unanswered : .answered(events, truncated: false)], cached: [:], paired: true)
      let snapshot = CalendarSnapshot.make(
        config: .options(options), size: .large, offset: 0, now: now, calendar: Self.calendar, locale: locale, load: load, phone: [], phoneRead: false)
      let data = WidgetData().with(
        calendar: "cal", snapshot: snapshot, options: options, weather: weather, now: now, calendar: Self.calendar, locale: locale, languages: ["it"])
      let interpreter = WidgetInterpreter(
        design: WidgetCalendarPresets.design(id: "cal", options: options), data: data, locale: locale, languages: ["it"])
      for scheme in [ColorScheme.light, .dark] {
        for (label, size) in [("338", CGSize(width: 338, height: 354)), ("321", CGSize(width: 321, height: 324))] {
          let file = directory.appendingPathComponent("month-\(name)-\(scheme == .dark ? "dark" : "light")-\(label).png")
          let fill = interpreter.backdropFill(in: scheme == .dark ? .dark : .light, size: .large)
          try writePNG(MonthFrame(draw: interpreter.draw(.large), size: size, scheme: scheme, fill: fill), to: file)
        }
      }
    }
  }

  @Test("a week nobody could read renders to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func renderUnreadWeek() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let options = WidgetCalendarOptions(view: .week, hub: ["c"])
    let locale = Locale(identifier: "it_IT")
    for (label, calendarSize, sizeClass, size) in [
      ("medium", CalendarSize.medium, WidgetSizeClass.medium, CGSize(width: 338, height: 158)),
      ("medium-se", .medium, .medium, CGSize(width: 292, height: 141)), ("large", .large, .large, CGSize(width: 338, height: 354)),
    ] {
      let load = CalendarLoad(calendars: [], reads: [:], cached: [:], paired: true)
      let snapshot = CalendarSnapshot.make(
        config: .options(options), size: calendarSize, offset: 0, now: RenderForecast.now, calendar: Self.calendar, locale: locale, load: load,
        phone: [], phoneRead: false)
      let data = WidgetData().with(
        calendar: "cal", snapshot: snapshot, options: options, now: RenderForecast.now, calendar: Self.calendar, locale: locale, languages: ["it"])
      let interpreter = WidgetInterpreter(
        design: WidgetCalendarPresets.design(id: "cal", options: options), data: data, locale: locale, languages: ["it"])
      try writePNG(
        MonthFrame(draw: interpreter.draw(sizeClass), size: size, scheme: .light, fill: nil),
        to: directory.appendingPathComponent("week-unread-\(label).png"))
    }
  }
}
