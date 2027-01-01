import Foundation
import SwiftUI
import Testing

@testable import PushKitCore
@testable import WatchCore
@testable import WidgetViews

// "Values shown" (planning#1640) as the Devices widgets draw it: one thermostat ticked for two values is two cells, each with
// the value the hub answered under that key. Invented devices and readings. Skipped unless `WIDGET_RENDER_OUT` names a directory.

/// One thermostat as three cells (its automatic value, the room's humidity, the target) and a sensor, in the words of `italian`.
/// The two cells of a chosen value are named after it, as a device drawn more than once is.
func valuesShownDevices(italian: Bool, named: Bool = true) throws -> [LevelDevice] {
  func words(_ text: String) -> [String: Any] { ["key": "vocab:test.\(text)", "params": [String: Any](), "text": text] }
  let name = italian ? "Termostato del soggiorno" : "Living room thermostat"
  func thermostat(_ value: String, own: String?, named valueLabel: String? = nil) throws -> LevelDevice {
    let read = try levelDevice("climate", label: name) { tile in
      tile["value"] = words(value)
      if italian { tile["stateText"] = words("Riscaldamento") }
    }
    return LevelDevice(
      design: read.design, tile: read.tile, values: read.values, commands: read.commands, controls: read.controls, label: read.label,
      slot: "hub-a", ownValue: own, valueLabel: valueLabel)
  }
  return [
    try thermostat("20.5°", own: nil), try thermostat("48%", own: "measurement:humidity", named: named ? (italian ? "Umidità" : "Humidity") : nil),
    try thermostat("21.0°", own: "control:setSetpoint", named: named ? (italian ? "Obiettivo" : "Target") : nil),
    try levelDevice("sensor", label: italian ? "Sensore della veranda" : "Porch sensor"),
  ]
}

@Suite struct WidgetRenderValuesShownTests {
  @Test("two values of one device are two cells, at every size, in both languages", .enabled(if: ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] != nil))
  @MainActor
  func render() throws {
    guard let path = ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"] else { return }
    let directory = URL(fileURLWithPath: path, isDirectory: true).appendingPathComponent("values-shown", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let small = CGSize(width: 158, height: 158)
    for (language, italian) in [("en", false), ("it", true)] {
      let devices = try valuesShownDevices(italian: italian)
      for (scheme, tag) in [(ColorScheme.dark, "dark"), (.light, "light")] {
        let palette = (scheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette
        func write(_ view: LevelGridView, _ name: String) throws {
          let framed = view.background(palette.surface.swiftUI).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .environment(\.colorScheme, scheme)
          try writePNG(framed, to: directory.appendingPathComponent("\(name)-\(language)-\(tag).png"))
        }
        // The single Device widget under "Value shown": the humidity cell alone, under its own name (it is drawn once).
        try write(devicesWidget(.device, .small, frame: small, devices: [try valuesShownDevices(italian: italian, named: false)[1]]), "device-small")
        for (sizeName, size, frame) in [("medium", LevelWidgetSize.medium, LevelFrame.phone390.medium), ("large", .large, LevelFrame.phone390.large)] {
          for format in DevicesGridFormat.allCases {
            try write(devicesWidget(.grid, size, format: format, frame: frame, devices: devices), "grid-\(sizeName)-\(format)")
          }
          try write(devicesWidget(.list, size, frame: frame, devices: devices), "list-\(sizeName)")
        }
      }
    }
  }
}
