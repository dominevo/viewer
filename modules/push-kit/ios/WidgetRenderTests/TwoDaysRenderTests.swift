import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The "Today and tomorrow" widget drawn with the real SwiftUI host (planning#1732), every size, light and dark, on a current
// phone and the smallest one. Invented events and weather. Skipped unless `WIDGET_RENDER_OUT` names a directory.

/// A Home Screen widget on a wallpaper, for the pictures.
struct HomeFrame<Content: View, Backdrop: View>: View {
  let size: CGSize
  let scheme: ColorScheme
  let backdrop: Backdrop
  let content: Content

  var body: some View {
    content
      .frame(width: size.width, height: size.height)
      .background(backdrop)
      .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
      .padding(10)
      .background(scheme == .dark ? Color.black : Color(white: 0.86))
      .environment(\.colorScheme, scheme)
  }

  /// The Home Screen sizes of a current phone and of the smallest one.
  static var sizes: [(WidgetSizeClass, String, CGSize)] {
    [
      (.small, "small", CGSize(width: 158, height: 158)), (.medium, "medium", CGSize(width: 338, height: 158)),
      (.large, "large", CGSize(width: 338, height: 354)), (.small, "small-se", CGSize(width: 141, height: 141)),
      (.medium, "medium-se", CGSize(width: 292, height: 141)), (.large, "large-se", CGSize(width: 292, height: 311)),
    ]
  }
}

@Suite("Two days render")
struct TwoDaysRenderTests {
  private static let calendar: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Rome")!
    return calendar
  }()
  private static let pink = "#D6457B", blue = "#3B6FD6", green = "#2E9E6B"

  private static func date(_ day: Int, _ hour: Int = 0, _ minute: Int = 0) -> Date {
    calendar.date(from: DateComponents(year: 2026, month: 12, day: day, hour: hour, minute: minute))!
  }
  private static func whole(_ title: String, _ from: Int, _ to: Int, _ colour: String) -> CalendarEventItem {
    CalendarEventItem(id: title, calendarId: "c", source: .hub, title: title, start: date(from), end: date(to + 1), allDay: true, colorHex: colour)
  }
  private static func at(_ title: String, _ day: Int, _ hour: Int, _ minute: Int, _ colour: String) -> CalendarEventItem {
    let start = date(day, hour, minute)
    return CalendarEventItem(
      id: "\(title)\(day)", calendarId: "c", source: .hub, title: title, start: start, end: start.addingTimeInterval(3600), allDay: false, colorHex: colour)
  }

  private static let drawn = [
    whole("Fiera a Milano", 14, 15, blue), at("Dentista", 15, 9, 30, pink), at("Riunione di progetto", 15, 14, 0, blue), at("Palestra", 15, 18, 30, pink),
    at("Cena da Marta", 15, 20, 15, green), whole("Plastica", 16, 16, green), at("Treno per Milano", 16, 8, 0, blue),
    at("Pranzo con Luca", 16, 13, 0, pink), at("Yoga", 16, 17, 45, pink),
  ]
  private static let busy =
    drawn + [whole("Settimana corta con orario ridotto in ufficio", 13, 19, pink), whole("Compleanno", 15, 16, green)]
    + (10...21).flatMap { [at("Telefonata di aggiornamento con il gruppo \($0)", 15, $0, 45, blue), at("Consegna numero \($0)", 16, $0, 5, green)] }

  @Test("the two days widget renders to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let kinds = ["partly-cloudy", "partly-cloudy", "cloudy", "cloudy", "rain", "rain", "rain", "rain"]
    let hours = (0..<48).map { index -> (String, Bool, Double) in
      let isDay = index < 6 || (20...30).contains(index)
      return (kinds[min(index / 3, 7)], isDay, Double(8 - abs(index % 24 - 4) / 2))
    }
    let sky = RenderForecast.forecast(
      condition: "partly-cloudy", temperature: 8, hours: hours, days: [("partly-cloudy", 9, 2), ("rain", 7, 3), ("clear", 8, 1)])
    // The first appointment still goes on, so the day is whole like the drawing.
    let morning = Self.date(15, 10)
    let cases: [(String, [CalendarEventItem], WeatherForecast?, Date, Bool)] = [
      ("drawing", Self.drawn, sky, morning, true), ("no-events", [], sky, morning, true), ("one", [Self.drawn[2], Self.drawn[8]], sky, morning, true),
      ("busy", Self.busy, sky, morning, true), ("no-forecast", Self.drawn, nil, morning, true),
      ("old", Self.drawn, sky, Self.date(15, 18), true), ("unread", [], sky, morning, false),
      ("phone-only", Self.drawn, sky, morning, false), ("phone-only-busy", Self.busy, sky, morning, false), ("12-hour", Self.drawn, sky, morning, true),
    ]
    for (name, events, weather, now, answered) in cases {
      let locale = Locale(identifier: name == "12-hour" ? "en_US" : "it_IT")
      // The same events, read from the iPhone while the hub does not answer.
      let phone = answered ? [] : events.map {
        CalendarEventItem(
          id: $0.id, calendarId: "p", source: .phone, title: $0.title, start: $0.start, end: $0.end, allDay: $0.allDay, colorHex: $0.colorHex)
      }
      let config = CalendarWidgetConfig.picked(view: .day, hub: ["c"], phone: ["p"], firstWeekday: .auto)
      let snapshots = (0...1).map { offset -> CalendarSnapshot in
        let period = CalendarPeriods.period(kind: .day, now: now, offset: offset, calendar: Self.calendar)
        let load = CalendarLoad(
          calendars: [], reads: answered ? [period.rangeKey: .answered(events, truncated: false)] : [:], cached: [:], paired: true)
        return CalendarSnapshot.make(
          config: config, size: .small, offset: offset, now: now, calendar: Self.calendar, locale: locale, load: load, phone: phone, phoneRead: !phone.isEmpty)
      }
      let face = TwoDaysFace.make(snapshots: snapshots, weather: weather, now: now, calendar: Self.calendar, locale: locale, languages: [name == "12-hour" ? "en" : "it"])
      for scheme in [ColorScheme.light, .dark] {
        let palette = scheme == .dark ? Palette.dark : Palette.light
        for (size, label, points) in HomeFrame<EmptyView, Color>.sizes {
          let file = directory.appendingPathComponent("days-\(name)-\(label)-\(scheme == .dark ? "dark" : "light").png")
          try writePNG(
            HomeFrame(size: points, scheme: scheme, backdrop: palette.surface.swiftUI, content: TwoDaysView(face: face, size: size)), to: file)
        }
      }
    }
  }
}
