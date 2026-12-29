import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WidgetViews

// The weather widget drawn with the real SwiftUI host (planning#1733), every size on a current phone and the smallest one:
// each sky, a long place name, a forecast with holes, an old one, and no forecast. It has one look, light and dark alike.
// Invented forecasts. Skipped unless `WIDGET_RENDER_OUT` names a directory.

@Suite("Weather render")
struct WeatherRenderTests {
  @Test("the weather widget renders to PNGs", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let now = RenderForecast.now
    let five = [("rain", 9.0, 7.0), ("rain", 7.0, 4.0), ("partly-cloudy", 8.0, 2.0), ("clear", 9.0, 0.0), ("cloudy", 10.0, 3.0)]
    let frost = [("snow", -8.0, -17.0), ("snow", -5.0, -12.0), ("clear", -11.0, -21.0), ("windy", 0.0, -9.0), ("cloudy", 2.0, 2.0)]
    let sun = RenderForecast.forecast(condition: "clear", temperature: 18, today: ("clear", 21, 11), days: [("clear", 21, 11), ("clear", 24, 12), ("partly-cloudy", 23, 13), ("rain", 17, 12), ("cloudy", 19, 10)])
    let cases: [(String, WeatherReading, String?, Date)] = [
      ("clouds", .forecast(RenderForecast.forecast(days: five)), nil, now), ("clear", .forecast(sun), nil, now),
      ("night", .forecast(RenderForecast.forecast(isDay: false, days: five)), nil, now),
      ("frost", .forecast(RenderForecast.forecast(name: "Rifugio delle Tre Cime Innevate", condition: "thunderstorm", temperature: -14, days: frost)), nil, now),
      ("holes", .forecast(RenderForecast.forecast(temperature: nil, today: ("unknown", nil, nil), hours: [])), nil, now),
      ("old", .forecast(RenderForecast.forecast(days: five)), nil, now.addingTimeInterval(7 * 3600)),
      ("12-hour", .forecast(RenderForecast.forecast(days: five)), nil, now),
      ("not-allowed", .problem(.notAllowed), nil, now), ("no-answer", .problem(.noAnswer), "Lago", now),
    ]
    for (name, reading, place, moment) in cases {
      let face = WeatherFace.make(reading, placeName: place, now: moment, locale: Locale(identifier: name == "12-hour" ? "en_US" : "it_IT"), languages: [name == "12-hour" ? "en" : "it"])
      for scheme in [ColorScheme.light, .dark] {
        for (size, label, points) in HomeFrame<EmptyView, Color>.sizes {
          let file = directory.appendingPathComponent("weather-\(name)-\(label)-\(scheme == .dark ? "dark" : "light").png")
          try writePNG(
            HomeFrame(size: points, scheme: scheme, backdrop: face.sky.gradient, content: WeatherWidgetView(face: face, size: size)), to: file)
        }
      }
    }
  }
}
