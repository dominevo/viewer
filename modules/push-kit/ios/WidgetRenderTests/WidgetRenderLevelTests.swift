import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// The level cells (planning#1417) through the real interpreter and the real host view, on the hub projector's own output.
// Written to `WIDGET_RENDER_OUT/levels`: each cell alone, and the mixed large grid (a wide strip over two-column rows).

private let unit = 90.0
private let spacing = 8.0

private func device(_ name: String, values: [String: WidgetValue] = [:]) throws -> LevelDevice {
  let url = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("Tests/Fixtures/levels/\(name).json")
  let root = try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
  func part(_ key: String) throws -> Data { try JSONSerialization.data(withJSONObject: try #require(root[key])) }
  return LevelDevice(
    design: try JSONDecoder.widget().decode(WidgetDesign.self, from: part("design")),
    tile: try #require(WatchTilesWire.decodeTile(root["tile"])), values: values,
    commands: try JSONDecoder().decode([String: WidgetCommand].self, from: part("commands")),
    controls: try JSONDecoder().decode([String: WidgetControl].self, from: part("controls")))
}

private func number(_ value: Double, _ unit: String, _ precision: Int = 0) -> WidgetValue {
  WidgetValue(value: .number(value), display: WidgetValueDisplay(unit: unit, precision: precision))
}

private let stationValues: [String: WidgetValue] = [
  "windSpeed": number(0, " m/s", 1), "windGust": number(0, " m/s", 1), "rainRate": number(0, " mm", 1), "rainDaily": number(0, " mm", 1),
  "pressure": number(989, " hPa"), "stationHumidity": number(91, "%"), "uv": number(0, ""), "solarRadiation": number(0, " W/m²"),
]

@MainActor
private func cell(_ device: LevelDevice, _ kind: LevelCell, width: Double, scheme: ColorScheme) -> some View {
  let draw = LevelInterpreter.draw(device, cell: kind, width: width, locale: Locale(identifier: "en_US"), languages: ["en"])
  return WidgetDrawView(draw: draw)
    .frame(width: width, height: kind.height(unit: unit, spacing: spacing), alignment: .top)
}

@MainActor
private func canvas<Content: View>(width: Double, height: Double, scheme: ColorScheme, @ViewBuilder _ content: () -> Content) -> some View {
  let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
  return content().padding(14).frame(width: width + 28, height: height + 28, alignment: .topLeading)
    .background(palette.surface.swiftUI).environment(\.colorScheme, scheme)
}

@Suite("Widget render levels")
struct WidgetRenderLevelTests {
  @Test("the level cells and the mixed grid render", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("levels", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let light = try device("light"), plug = try device("plug"), lock = try device("lock"), cover = try device("cover")
    let sensor = try device("sensor"), climate = try device("climate"), station = try device("station", values: stationValues)
    for (name, scheme) in [("dark", ColorScheme.dark), ("light", .light)] {
      let single: [(String, LevelDevice, LevelCell, Double)] = [
        ("small-light", light, .small, 156), ("small-cover", cover, .small, 156), ("small-sensor", sensor, .small, 156),
        ("strip-station", station, .mediumStrip, 336), ("full-station", station, .mediumFull, 336), ("full-climate", climate, .mediumFull, 336),
        ("row-cover", cover, .row, 164), ("row-lock", lock, .row, 164), ("tap-light", light, .tap, 164),
      ]
      for (label, device, kind, width) in single {
        let view = canvas(width: width, height: kind.height(unit: unit, spacing: spacing), scheme: scheme) { cell(device, kind, width: width, scheme: scheme) }
        try writePNG(view, to: directory.appendingPathComponent("\(label)-\(name).png"))
      }
      let rows: [[LevelDevice]] = [[light, plug], [cover, lock], [climate, sensor]]
      let grid = canvas(width: 336, height: 6 * (unit + spacing), scheme: scheme) {
        VStack(alignment: .leading, spacing: spacing) {
          cell(station, .mediumStrip, width: 336, scheme: scheme)
          ForEach(0..<rows.count, id: \.self) { index in
            HStack(spacing: spacing) {
              ForEach(0..<2, id: \.self) { column in cell(rows[index][column], .row, width: 164, scheme: scheme) }
            }
          }
        }
      }
      try writePNG(grid, to: directory.appendingPathComponent("grid-\(name).png"))
    }
  }
}
