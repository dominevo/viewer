import Foundation
import SwiftUI
import Testing
import WidgetKit

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The designs the app's designer writes (`Tests/Fixtures/designer`, planning#1617), decoded, answered and drawn by the host
// the widgets use: a weather station whose value and ends are three paths of one device, and an end on another device. On
// the watch each is drawn as the face paints it in full colour, in one hue (a tinted or night face) and dimmed.

private let designs = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
  .appendingPathComponent("Tests/Fixtures/designer")

private func design(_ name: String) throws -> WidgetDesign {
  try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: designs.appendingPathComponent("\(name).json")))
}

/// What the hub answers, by path.
private struct Station: WidgetValueSource {
  var temperature = 12.5
  var low = 5.0
  var high = 20.0
  var quantity = "temperature"
  var unit = "°C"
  /// Whether the hub has a history of the value: its points and its change.
  var history = true

  /// A day that falls, then climbs to the reading.
  private static let shape: [Double] = [0.35, 0.5, 0.42, 0.2, 0.3, 0.55, 0.48, 0.75, 0.68, 0.95, 0.88]

  func values(for sources: [WidgetSource]) async -> [WidgetValue] {
    sources.map { source in
      let number: Double
      switch source.path {
      case "temperatureMin": number = low
      case "temperatureMax", "value": number = high
      case "dewPoint": number = low + (high - low) / 4
      default: number = temperature
      }
      let asksToday = source.readItem["today"] as? Bool == true
      return WidgetValue(
        value: .number(number), quantity: quantity, display: WidgetValueDisplay(unit: unit, precision: unit == "hPa" ? 0 : 1),
        series: history && source.trendWindow != nil && high.isFinite ? Self.shape.map { low + (high - low) * $0 } : nil,
        trend: history ? source.trendWindow.map { WidgetValueTrend(delta: (high.isFinite ? high - low : 15) * 0.08, window: $0, from: number) } : nil,
        today: asksToday && high.isFinite ? WidgetValueToday(min: low, max: high) : nil)
    }
  }
}

private enum Look: String, CaseIterable { case colour, night, dimmed }

private struct Face: View {
  let draw: WidgetDraw
  let size: WidgetSizeClass
  let points: CGSize
  let look: Look

  private var inked: some View {
    WidgetDrawView(draw: draw)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: size.isRound ? .center : .leading)
      .frame(width: points.width, height: points.height)
      .environment(\.colorScheme, .dark)
      .environment(\.widgetRenderingMode, look == .night ? .accented : .fullColor)
  }

  var body: some View {
    Group {
      // The system keeps the opacity of what is drawn and paints it in the face's hue.
      if look == .night { Color.red.mask { inked } } else { inked.opacity(look == .dimmed ? 0.5 : 1) }
    }
    .frame(width: points.width, height: points.height)
    // A round face masks what is outside its circle.
    .clipShape(size.isRound ? AnyShape(Circle()) : AnyShape(Rectangle()))
    .background(size.isRound ? AnyView(Circle().fill(.white.opacity(0.12))) : AnyView(Color.clear))
    .padding(6)
    .background(Color.black)
  }
}

private struct Board: View {
  let rows: [(String, [AnyView])]

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      ForEach(rows.indices, id: \.self) { index in
        HStack(spacing: 4) {
          Text(rows[index].0).font(.system(size: 9)).foregroundStyle(.gray).frame(width: 90, alignment: .leading)
          ForEach(rows[index].1.indices, id: \.self) { rows[index].1[$0] }
        }
      }
    }
    .padding(8).background(Color.black)
  }
}

@Suite("Designer designs render")
struct WidgetRenderDesignerTests {
  private static var output: URL? {
    ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"].map { URL(fileURLWithPath: $0, isDirectory: true) }
  }

  private func draw(_ name: String, _ size: WidgetSizeClass, _ station: Station = Station()) async throws -> WidgetDraw {
    let design = try design(name)
    let data = await WidgetData.read(design, values: station)
    return WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"]).draw(size)
  }

  @Test("every design decodes, and a round face can draw the ones the watch offers there")
  func decode() async throws {
    let names = try FileManager.default.contentsOfDirectory(atPath: designs.path).filter { $0.hasSuffix(".json") }
    #expect(names.count >= 15)
    for file in names {
      let name = String(file.dropLast(5))
      let design = try design(name)
      for size in design.families {
        if case .notice = try await draw(name, size) { Issue.record("\(name) \(size) draws the notice") }
        if design.place == .watch { #expect(WatchDesignList.fits(design, family: size), "\(name) \(size)") }
      }
    }
  }

  @Test("the watch faces, in full colour, one hue and dimmed", .enabled(if: Self.output != nil))
  @MainActor
  func watchFaces() async throws {
    guard let output = Self.output else { return }
    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    let readings: [(String, Station)] = [
      ("12.5", Station()), ("-12.5", Station(temperature: -12.5, low: -20, high: 40)),
      ("1018", Station(temperature: 1018, low: 980, high: 1040, quantity: "pressure", unit: "hPa")),
      ("no max", Station(high: .nan)),
    ]
    for look in Look.allCases {
      var round: [(String, [AnyView])] = []
      for name in ["watch-ring", "watch-ring-today", "watch-full", "watch-stack", "watch-stack-today", "watch-value", "watch-value-no-unit"] {
        for (label, station) in readings {
          var cells: [AnyView] = []
          for side in [42.0, 50.0, 76.0] {
            let drawn = try await draw(name, .accessoryCircular, station)
            cells.append(AnyView(Face(draw: drawn, size: .accessoryCircular, points: CGSize(width: side, height: side), look: look)))
          }
          round.append(("\(name.dropFirst(6)) \(label)", cells))
        }
      }
      try writePNG(Board(rows: round), to: output.appendingPathComponent("watch-round-\(look.rawValue).png"))
      var wide: [(String, [AnyView])] = []
      for name in ["watch-ring", "watch-ring-range-unit", "watch-full", "watch-bar", "watch-zones", "watch-stack", "watch-stack-today", "watch-value", "watch-value-no-unit", "watch-list", "watch-list-grid"] {
        var cells: [AnyView] = []
        for points in [CGSize(width: 150, height: 47), CGSize(width: 178, height: 56)] {
          let drawn = try await draw(name, .accessoryRectangular)
          cells.append(AnyView(Face(draw: drawn, size: .accessoryRectangular, points: points, look: look)))
        }
        wide.append((String(name.dropFirst(6)), cells))
      }
      try writePNG(Board(rows: wide), to: output.appendingPathComponent("watch-wide-\(look.rawValue).png"))
    }
  }

  @Test("the Home Screen sizes, in full colour and one hue", .enabled(if: Self.output != nil))
  @MainActor
  func homeScreen() async throws {
    guard let output = Self.output else { return }
    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    for (label, look, scheme) in [("dark", Look.colour, ColorScheme.dark), ("light", .colour, .light), ("tinted", .night, .dark)] {
      var rows: [(String, [AnyView])] = []
      for name in ["home-ring", "home-ring-coloured", "home-ring-today", "home-list", "home-list-two", "home-list-grid", "home-bar", "home-zones", "home-stack", "home-stack-range-unit", "home-stack-icon", "home-value", "home-value-icon", "home-value-today", "home-trend", "home-trend-no-unit", "home-extremes"] {
        guard FileManager.default.fileExists(atPath: designs.appendingPathComponent("\(name).json").path) else { continue }
        var cells: [AnyView] = []
        for (size, width) in [(WidgetSizeClass.small, 155.0), (.medium, 329.0)] {
          let drawn = try await draw(name, size)
          let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
          cells.append(
            AnyView(
              // The room the design widget has: the system's content margin and its own inset, its content in the middle.
              WidgetDrawView(draw: drawn).frame(width: width - 36, height: 155 - 36).padding(18)
                .environment(\.colorScheme, scheme)
                .environment(\.widgetRenderingMode, look == .night ? .accented : .fullColor)
                .background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 20))))
        }
        rows.append((String(name.dropFirst(5)), cells))
      }
      try writePNG(Board(rows: rows), to: output.appendingPathComponent("home-\(label).png"))
    }
  }

  /// Every style on the smallest and the largest face, round and wide: a plain value, a negative one, four digits, an end with
  /// no answer, a hub with no history.
  @Test("every style on the watch, by look", .enabled(if: Self.output != nil))
  @MainActor
  func styles() async throws {
    guard let output = Self.output else { return }
    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    let readings: [(String, Station)] = [
      ("12.5", Station()), ("-12.5", Station(temperature: -12.5, low: -20, high: 40)),
      ("1018", Station(temperature: 1018, low: 980, high: 1040, quantity: "pressure", unit: "hPa")),
      ("100 %", Station(temperature: 100, low: 0, high: 100, quantity: "humidity", unit: "%")), ("no max", Station(high: .nan)), ("no history", Station(history: false)), ("at min", Station(temperature: 5)), ("at max", Station(temperature: 20)),
    ]
    let groups: [(String, [String])] = [
      ("value", ["watch-value", "watch-value-today", "watch-trend"]), ("coloured", ["watch-ring-coloured", "watch-ring-coloured-scale"]), ("gauge", ["watch-ring", "watch-ring-long-name", "watch-full", "watch-full-icon", "watch-bar"]),
      ("zones", ["watch-zones", "watch-stack", "watch-stack-long-name"]), ("line", ["watch-line", "watch-area", "watch-bars", "watch-extremes"]),
      ("list", ["watch-list", "watch-list-plain", "watch-list-grid", "watch-list-grid-plain"]),
    ]
    for look in Look.allCases {
      for (group, names) in groups {
        var rows: [(String, [AnyView])] = []
        for name in names where FileManager.default.fileExists(atPath: designs.appendingPathComponent("\(name).json").path) {
          for (label, station) in look == .colour ? readings : [readings[0]] {
            var cells: [AnyView] = []
            for (size, width, height) in [
              (WidgetSizeClass.accessoryCircular, 42.0, 42.0), (.accessoryCircular, 50, 50), (.accessoryCircular, 76, 76), (.accessoryRectangular, 150, 47),
              (.accessoryRectangular, 178, 56), (.accessoryRectangular, 172, 76),
            ] {
              let drawn = try await draw(name, size, station)
              cells.append(AnyView(Face(draw: drawn, size: size, points: CGSize(width: width, height: height), look: look)))
            }
            rows.append(("\(name.dropFirst(6)) \(label)", cells))
          }
        }
        try writePNG(Board(rows: rows), to: output.appendingPathComponent("styles-\(group)-\(look.rawValue).png"))
      }
    }
  }
}
