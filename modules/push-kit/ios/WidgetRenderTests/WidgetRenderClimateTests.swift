import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore

// Climate and fan devices through the REAL mapping (planning#1399): `WatchTile` values go through `WidgetTileItems.item`,
// so the controls are what a Devices widget would draw after the two-control cap. Written to `WIDGET_RENDER_OUT/climate-fan`.

private func modes(_ current: String?) -> WatchTileSecondary {
  .modes(
    current: current,
    options: [WatchTileModeOption(value: "heat", label: "Heat"), WatchTileModeOption(value: "manual", label: "Manual"), WatchTileModeOption(value: "off", label: "Off")])
}

private func tile(
  _ id: Int, _ name: String, _ kind: String, icon: String, state: String, text: String, tone: WatchTileTone, primary: String,
  secondary: [WatchTileSecondary]
) -> WatchTile {
  WatchTile(
    ref: .device(id), authority: id, kind: kind, name: name, stateText: text, value: nil, tone: tone, guarded: false,
    primary: WatchTileAction(id: primary, label: "Go", confirm: nil, needsInput: false, local: false), primaryGated: false,
    secondary: secondary, icon: icon, state: state)
}

private let kitchen = tile(
  1, "Kitchen", "light", icon: "lightbulb", state: "on", text: "On · 60%", tone: .warning, primary: "turnOff",
  secondary: [.level(value: 60, step: 10)])
private let blind = tile(
  2, "Living blind", "cover", icon: "blinds", state: "open", text: "40% open", tone: .info, primary: "close",
  secondary: [.position(value: 40, canStop: true)])
private let climate = tile(
  3, "Living climate", "climate", icon: "thermometer", state: "heat", text: "20.8 °C", tone: .danger, primary: "turnOff",
  secondary: [.setpoint(value: 21.5, unit: "°C", min: 15, max: 28, step: 0.5), modes("heat")])
private let fan = tile(
  4, "Bedroom fan", "fan", icon: "fan", state: "on", text: "On · 40%", tone: .success, primary: "turnOff",
  secondary: [.speed(value: 40, steps: 5)])
private let officeFan = tile(
  5, "Office fan", "fan", icon: "fan", state: "on", text: "On · 60%", tone: .success, primary: "turnOff",
  secondary: [
    .speed(value: 60, steps: 5),
    .modes(current: "auto", options: [WatchTileModeOption(value: "auto", label: "Auto"), WatchTileModeOption(value: "low", label: "Low"), WatchTileModeOption(value: "high", label: "High")]),
  ])
private let study = tile(
  6, "Study climate", "climate", icon: "thermometer", state: "off", text: "Off", tone: .muted, primary: "turnOn",
  secondary: [.setpoint(value: 19, unit: "°C", min: 15, max: 28, step: 0.5), modes("off")])

private func describe(_ item: WidgetItem) -> String {
  guard case .controls(let found)? = item["controls"] else { return "none" }
  return found.map { control -> String in
    switch control {
    case .buttons(let b): return "buttons(\(b.map(\.id).joined(separator: ",")))"
    case .stepper(_, let value, _): return "stepper(\(value))"
    case .chips(let c, let selected, _): return "chips(\(c.map(\.id).joined(separator: ",")), selected \(selected ?? "-"))"
    case .slider: return "slider"
    }
  }.joined(separator: " + ")
}

private func fixture(_ name: String, file: StaticString = #filePath) throws -> String {
  let url = URL(fileURLWithPath: "\(file)").deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("Tests/Fixtures/presets/\(name).json")
  return try String(contentsOf: url, encoding: .utf8)
}

@Suite("Widget render climate and fan")
struct WidgetRenderClimateTests {
  @Test("climate and fan devices render through the real tile mapping", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("climate-fan", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    for tile in [climate, fan, officeFan, study, kitchen, blind] {
      print("[climate-fan] \(tile.name): \(describe(WidgetTileItems.item(tile, density: .extended, languages: ["en"])))")
    }
    func items(_ tiles: [WatchTile]) -> [WidgetItem] { tiles.map { WidgetTileItems.item($0, density: .extended, languages: ["en"]) } }
    let roomy = WidgetDevicesOptions(title: "Home", deviceIds: Array(1...6), density: .extended)
    let list = try fixture("devices-list-extended")
    let single = try fixture("devices-single-extended")
    let grid = try fixture("devices-grid-extended")
    let cases: [(String, String, WidgetSizeClass, [WatchTile])] = [
      ("grid-extended-roomy6-large", WidgetDevicesPresets.document(kind: .grid, options: roomy), .large, [climate, fan, officeFan, study, kitchen, blind]),
      ("grid-extended-medium", grid, .medium, [climate, fan]),
      ("list-extended-large", list, .large, [climate, fan, officeFan, study, kitchen, blind]),
      ("device-extended-medium", single, .medium, [climate]),
    ]
    for (name, json, size, tiles) in cases {
      let decoder = JSONDecoder()
      decoder.userInfo[.widgetGuard] = WidgetDecodeGuard()
      let design = try decoder.decode(WidgetDesign.self, from: Data(json.utf8))
      let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]], collections: ["d.items": items(tiles)])
      let interpreter = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"])
      let draw = interpreter.draw(size)
      for (scheme, label) in [(ColorScheme.light, "light"), (.dark, "dark")] {
        try writePNG(Frame(interpreter: interpreter, draw: draw, size: size, scheme: scheme), to: directory.appendingPathComponent("\(name)-\(label).png"))
      }
    }
  }
}
