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
