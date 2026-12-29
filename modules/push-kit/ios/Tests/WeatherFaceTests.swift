import Foundation
import Testing

@testable import PushKitCore

// The weather widget (planning#1733): what each size writes. Invented forecasts.

@Suite("Weather widget face")
struct WeatherFaceTests {
  private let now = WeatherFixture.now
  private func face(_ forecast: WeatherForecast, at moment: Date? = nil) -> WeatherFace {
    WeatherFace.make(.forecast(forecast), placeName: nil, now: moment ?? now, locale: Locale(identifier: "it_IT"), languages: ["it"])
  }

  @Test("now: the place, the temperature, the words and today's range")
  func current() {
    let face = face(WeatherFixture.forecast())
    #expect(face.place == WeatherText.home(preferredLanguages: ["it"]))
    #expect(face.temperature == "7\u{00B0}")
    #expect(face.icon == "cloud")
    #expect(face.words == WeatherText.words(.cloudy, preferredLanguages: ["it"]))
    #expect(face.highLow == "\u{2191} 9\u{00B0} \u{2193} 7\u{00B0}")
    #expect(face.note == nil)
    #expect(face.problem == nil)
    #expect(self.face(WeatherFixture.forecast(name: "Lago")).place == "Lago")
  }

  @Test("the six hours start from the one running, on the clock of the place")
  func hours() {
    let face = face(WeatherFixture.forecast())
    #expect(face.hours.map(\.label) == ["11", "12", "13", "14", "15", "16"])
    #expect(face.hours.map(\.temperature) == ["7\u{00B0}", "7\u{00B0}", "8\u{00B0}", "9\u{00B0}", "8\u{00B0}", "8\u{00B0}"])
    #expect(face.hours[4].icon == "cloud-rain")
    #expect(self.face(WeatherFixture.forecast(), at: now.addingTimeInterval(2 * 3600)).hours.first?.label == "13")
  }

  @Test("a phone on a twelve-hour clock reads its hours that way, any other keeps the two digits")
  func twelveHours() {
    func labels(_ locale: String) -> [String] {
      WeatherFace.make(.forecast(WeatherFixture.forecast()), placeName: nil, now: now, locale: Locale(identifier: locale), languages: ["en"])
        .hours.prefix(3).map { $0.label.replacingOccurrences(of: "\u{202F}", with: " ") }
    }
    #expect(labels("en_US") == ["11 AM", "12 PM", "1 PM"])
    // The phone's own switch, over what the region does.
    #expect(labels("en_US@hours=h23") == ["11", "12", "13"])
    #expect(labels("it_IT@hours=h12").last?.contains("1") == true && labels("it_IT@hours=h12").last != "13")
    for other in ["en_GB", "it_IT", "de_DE", "fr_FR"] { #expect(labels(other) == ["11", "12", "13"], "\(other)") }
  }

  @Test("the date of a day is Gregorian whatever calendar the phone counts in", arguments: [Calendar.Identifier.buddhist, .japanese, .islamicUmmAlQura])
  func gregorianDates(_ identifier: Calendar.Identifier) {
    var phone = Calendar(identifier: identifier)
    phone.timeZone = TimeZone(identifier: "Europe/Rome")!
    // Half past midnight of the 16th in Rome, still the 15th in UTC.
    let moment = ISO8601DateFormatter().date(from: "2026-12-15T23:30:00Z")!
    #expect(WeatherForecast.key(moment, calendar: phone) == "2026-12-16")
    #expect(WidgetDeepLink.dayTarget(moment, calendar: phone) == "day:2026-12-16")
    let span = CalendarWire.localSpan(startMs: 1_797_292_800_000, endMs: 1_797_379_200_000, allDay: true, calendar: phone)
    #expect(WeatherForecast.key(span.start, calendar: phone) == "2026-12-15")
    #expect(span.start == ISO8601DateFormatter().date(from: "2026-12-14T23:00:00Z")!)
  }

  @Test("a number no thermometer gives is not known, and never stops the widget", arguments: [1e300, -1e300, .greatestFiniteMagnitude, 1e19, 5000])
  func absurdTemperature(_ value: Double) {
    #expect(WeatherText.degrees(value) == WidgetFormatter.dash)
    let face = face(WeatherFixture.forecast(temperature: value, days: [("2026-12-15", "rain", value, 3), ("2026-12-16", "rain", 8, -value), ("2026-12-17", "rain", 8, 2)]))
    #expect(face.temperature == WidgetFormatter.dash)
    // It does not stretch the scale of the other days either.
    #expect(face.days.map(\.bar) == [nil, nil, WeatherBar(from: 0, to: 1)])
  }

  @Test("an event that ends out of any clock does not stop the widgets that count its minutes")
  func absurdMoment() {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Rome")!
    let event = CalendarEventItem(
      id: "e", calendarId: "c", source: .hub, title: "E", start: now.addingTimeInterval(-60), end: Date(timeIntervalSince1970: 1e300), allDay: false,
      colorHex: "#336699")
    #expect(CalendarGlance.make(events: [event], now: now, calendar: calendar).reading(of: event).minutes != nil)
    #expect(!face(WeatherFixture.forecast(hours: [(0, "cloudy", true, 7), (Int(1e12), "cloudy", true, 7)])).hours.isEmpty)
  }

  @Test("the five days share one scale of temperatures")
  func days() {
    let days = face(WeatherFixture.forecast()).days
    #expect(days.map(\.name) == ["Oggi", "mer", "gio", "ven", "sab"])
    #expect(days.map(\.low) == ["7\u{00B0}", "4\u{00B0}", "2\u{00B0}", "0\u{00B0}", "3\u{00B0}"])
    #expect(days.map(\.high) == ["9\u{00B0}", "7\u{00B0}", "8\u{00B0}", "9\u{00B0}", "10\u{00B0}"])
    #expect(days[0].bar == WeatherBar(from: 0.7, to: 0.9))
    #expect(days[3].bar == WeatherBar(from: 0, to: 0.9))
    #expect(days[4].bar == WeatherBar(from: 0.3, to: 1))
  }

  @Test("a temperature nobody knows is a dash and has no bar; one temperature for all fills it")
  func unknown() {
    let partial = face(WeatherFixture.forecast(temperature: nil, days: [("2026-12-15", "rain", nil, 3), ("2026-12-16", "rain", 8, 2)], hours: []))
    #expect(partial.temperature == WidgetFormatter.dash)
    #expect(partial.days.map(\.bar) == [nil, WeatherBar(from: 0, to: 1)])
    #expect(partial.days[0].high == WidgetFormatter.dash)
    #expect(partial.hours.isEmpty)
    #expect(face(WeatherFixture.forecast(days: [("2026-12-15", "rain", 5, 5)])).days[0].bar == WeatherBar(from: 0, to: 1))
    #expect(face(WeatherFixture.forecast(days: [])).highLow == nil)
  }

  @Test(
    "the background follows the sky",
    arguments: [
      ("clear", true, WeatherSky.clear), ("mostly-clear", true, .clear), ("partly-cloudy", true, .clear), ("cloudy", true, .clouds), ("rain", true, .clouds),
      ("snow", true, .clouds), ("clear", false, .night), ("rain", false, .night), ("something-new", true, .clouds),
    ])
  func sky(_ condition: String, _ isDay: Bool, _ expected: WeatherSky) {
    #expect(face(WeatherFixture.forecast(condition: condition, isDay: isDay)).sky == expected)
  }

  @Test("an old forecast stays, with its age")
  func old() {
    let face = face(WeatherFixture.forecast(), at: now.addingTimeInterval(7 * 3600))
    #expect(face.note?.contains("11:00") == true)
    #expect(face.temperature == "7\u{00B0}")
    #expect(face.words == WeatherText.words(.cloudy, preferredLanguages: ["it"]))
  }

  @Test("each reason for having no forecast is said, with the place it is about", arguments: WeatherProblem.allCases)
  func problems(_ problem: WeatherProblem) {
    let face = WeatherFace.make(.problem(problem), placeName: "Lago", now: now, locale: Locale(identifier: "it_IT"), languages: ["it"])
    #expect(face.place == "Lago")
    #expect(face.problem == WeatherText.problem(problem, preferredLanguages: ["it"]))
    #expect(face.problem?.isEmpty == false)
    #expect(face.hours.isEmpty)
    #expect(face.days.isEmpty)
    #expect(face.spoken.contains(face.problem ?? "-"))
  }

  @Test("a tap opens the weather page of the Calendar app at the place shown")
  func link() {
    let url = WidgetDeepLink.url(forLanding: "calendar", target: WidgetDeepLink.weatherTarget(placeId: "home"), scheme: "app")
    #expect(url?.absoluteString == "app://landing/calendar?t=weather%3Ahome")
  }

  @Test("the next hours are drawn without another read")
  func moments() {
    let from = now.addingTimeInterval(20 * 60)
    #expect(WeatherFace.moments(from: from, count: 3) == [from, now.addingTimeInterval(3600), now.addingTimeInterval(7200)])
  }
}
