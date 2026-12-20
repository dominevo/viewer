import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore

// Composite devices in the three Devices widgets (planning#1418), through the real tile mapping and the real value rows.
// Written to `WIDGET_RENDER_OUT/device-values`: the Device widget with a weather station (small and medium), and the list
// and the grid with the station beside a plain light and a vacuum.

private func tile(_ id: Int, _ name: String, icon: String, text: String, tone: WatchTileTone, kind: String, runnable: Bool = true) -> WatchTile {
  WatchTile(
    ref: .device(id), authority: id, kind: kind, name: name, stateText: text, value: nil, tone: tone, guarded: false,
    primary: runnable ? WatchTileAction(id: "turnOn", label: "Go", confirm: nil, needsInput: false, local: false) : nil,
    primaryGated: false, secondary: [], icon: icon, state: "on")
}

private let station = tile(1, "Weather station", icon: "cloud-sun", text: "21°", tone: .info, kind: "sensor", runnable: false)
private let light = tile(2, "Desk light", icon: "lightbulb", text: "On · 60%", tone: .warning, kind: "light")
private let vacuum = tile(3, "Hall vacuum", icon: "bot", text: "Docked", tone: .success, kind: "vacuum")

private func reading(_ value: Double, _ unit: String) -> WidgetValue {
  WidgetValue(value: .number(value), display: WidgetValueDisplay(unit: unit, precision: 0))
}

/// The catalogue's values in the hub's order, with what the hub reads for each.
private let catalogue: [Int: [(DeviceValueOption, WidgetValue)]] = [
  1: [
    (DeviceValueOption(id: "s|t", cap: "s", path: "t", label: "Temperature", quantity: "temperature"), reading(21, "°")),
    (DeviceValueOption(id: "s|h", cap: "s", path: "h", label: "Humidity", quantity: "humidity"), reading(64, "%")),
    (DeviceValueOption(id: "s|w", cap: "s", path: "w", label: "Wind", quantity: "speed"), reading(12, "km/h")),
    (DeviceValueOption(id: "s|r", cap: "s", path: "r", label: "Rain", quantity: "precipitation"), reading(2, "mm")),
    (DeviceValueOption(id: "s|l", cap: "s", path: "l", label: "Light", quantity: "illuminance"), reading(430, "lx")),
  ],
  5: [
    (DeviceValueOption(id: "c|t", cap: "c", path: "t", label: "Temperature", quantity: "temperature"), reading(20.8, "°C")),
    (DeviceValueOption(id: "c|s", cap: "c", path: "s", label: "Setpoint", quantity: "temperature"), reading(21.5, "°C")),
    (DeviceValueOption(id: "c|h", cap: "c", path: "h", label: "Humidity", quantity: "humidity"), reading(48, "%")),
  ],
  4: [
    (DeviceValueOption(id: "f|p", cap: "f", path: "p", label: "Speed"), reading(40, "%")),
    (DeviceValueOption(id: "f|m", cap: "f", path: "m", label: "Mode"), WidgetValue(value: .text("auto"))),
  ],
  3: [
    (DeviceValueOption(id: "v|s", cap: "v", path: "s", label: "State"), WidgetValue(value: .text("docked"))),
    (DeviceValueOption(id: "b|l", cap: "b", path: "l", label: "Battery", quantity: "ratio"), reading(87, "%")),
  ],
]

private func rich(_ id: Int, _ name: String, kind: String, icon: String, text: String, secondary: [WatchTileSecondary]) -> WatchTile {
  WatchTile(
    ref: .device(id), authority: id, kind: kind, name: name, stateText: text, value: nil, tone: .success, guarded: false,
    primary: WatchTileAction(id: "turnOff", label: "Go", confirm: nil, needsInput: false, local: false), primaryGated: false,
    secondary: secondary, icon: icon, state: "on")
}

private let fan = rich(
  4, "Bedroom fan", kind: "fan", icon: "fan", text: "On · 40%",
  secondary: [
    .speed(value: 40, steps: 5),
    .modes(current: "auto", options: [WatchTileModeOption(value: "auto", label: "Auto"), WatchTileModeOption(value: "low", label: "Low"), WatchTileModeOption(value: "high", label: "High")]),
  ])
private let climate = rich(
  5, "Living climate", kind: "climate", icon: "thermometer", text: "20.8 °C",
  secondary: [
    .setpoint(value: 21.5, unit: "°C", min: 15, max: 28, step: 0.5),
    .modes(current: "heat", options: [WatchTileModeOption(value: "heat", label: "Heat"), WatchTileModeOption(value: "manual", label: "Manual"), WatchTileModeOption(value: "off", label: "Off")]),
  ])

private struct Source: WidgetValueSource {
  func values(for sources: [WidgetSource]) async -> [WidgetValue] {
    sources.map { source in
      catalogue[source.deviceId]?.first { $0.0.cap == source.cap && $0.0.path == source.path }?.1 ?? WidgetValue(value: nil)
    }
  }
}

@Suite("Widget render device values")
struct WidgetRenderDeviceValuesTests {
  @Test("composite devices render in the three Devices widgets", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() async throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("device-values", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let file = DeviceValueCatalogFile(slot: "ab", devices: Dictionary(uniqueKeysWithValues: catalogue.map { (String($0.key), $0.value.map(\.0)) }))
    let cases: [(String, DevicesWidgetKind, WidgetSizeClass, [WatchTile])] = [
      ("device-small", .single, .small, [station]), ("device-medium", .single, .medium, [station]),
      ("device-large-station", .single, .large, [station]), ("device-large-fan", .single, .large, [fan]),
      ("device-large-climate", .single, .large, [climate]),
      ("list-medium", .list, .medium, [station, light]), ("list-large", .list, .large, [station, light, vacuum]),
      ("grid-medium", .grid, .medium, [station, light]), ("grid-large", .grid, .large, [station, light, vacuum]),
    ]
    for (name, kind, size, tiles) in cases {
      let ids = tiles.compactMap { tile -> Int? in if case .device(let id) = tile.ref { return id } else { return nil } }
      let plain = WidgetDevicesOptions(deviceIds: ids, density: .extended)
      let rows = await DeviceValueRows.collect(
        deviceIds: ids, kind: kind, size: size, options: plain, slot: "ab", catalog: file, source: Source(), log: nil)
      let options = WidgetDevicesOptions(deviceIds: ids, density: .extended, compositeValues: !rows.isEmpty)
      let data = WidgetData(records: ["hint": ["empty": .text("Choose devices")]])
        .with(
          tilesFor: WidgetSource(key: "d", kind: .deviceTiles, deviceIds: ids, limit: ids.count), tiles: tiles, now: Date(), density: .extended,
          slot: "ab", preferredLanguages: ["en"], valueRows: rows, allControls: kind == .single && size == .large)
      let design = WidgetDevicesPresets.design(kind: kind, options: options)
      let interpreter = WidgetInterpreter(design: design, data: data, locale: Locale(identifier: "en_US"), languages: ["en"])
      let draw = interpreter.draw(size)
      for (scheme, label) in [(ColorScheme.light, "light"), (.dark, "dark")] {
        try writePNG(Frame(interpreter: interpreter, draw: draw, size: size, scheme: scheme), to: directory.appendingPathComponent("\(name)-\(label).png"))
      }
    }
  }
}
