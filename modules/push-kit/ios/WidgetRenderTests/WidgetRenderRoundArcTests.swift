import AppKit
import Foundation
import SwiftUI
import Testing
import WidgetKit

@testable import PushKitCore
@testable import WidgetViews

// The arc that is a whole round face (planning#1664), one picture per reading, size and rendering mode, large enough to be
// judged by eye. The pictures of one hue are white: whoever lays them out paints them in the hue of a face.

private struct ArcReading {
  let name: String
  let value: Double?
  let low: Double?
  let high: Double?
  var precision = 1
  var quantity = "temperature"
  var unit = "°C"
  var design = "watch-ring"
}

private let readings: [ArcReading] = [
  ArcReading(name: "whole", value: 8.9, low: 7, high: 12),
  ArcReading(name: "decimals", value: 8.9, low: 7.4, high: 12.3),
  ArcReading(name: "narrow", value: 4.2, low: 3.6, high: 4.4),
  ArcReading(name: "same-whole", value: 21, low: 20.6, high: 21.4),
  ArcReading(name: "no-value", value: nil, low: 7, high: 12),
  ArcReading(name: "two-figures", value: 21.5, low: 18, high: 24),
  ArcReading(name: "negative", value: -3, low: -8, high: 4, precision: 0),
  ArcReading(name: "percent", value: 65, low: 40, high: 80, precision: 0),
  ArcReading(name: "pressure", value: 1013, low: 990, high: 1030, precision: 0, quantity: "pressure", unit: "hPa"),
  ArcReading(name: "no-minimum", value: 8.9, low: nil, high: 12),
  ArcReading(name: "at-minimum", value: 7, low: 7, high: 12),
  ArcReading(name: "at-maximum", value: 12.4, low: 7.4, high: 12.4),
  ArcReading(name: "coloured", value: 8.9, low: 7, high: 12, design: "watch-ring-coloured"),
  ArcReading(name: "scale", value: 8.9, low: 7, high: 12, design: "watch-ring-coloured-scale"),
  ArcReading(name: "zones", value: 8.9, low: 7, high: 12, design: "watch-zones"),
  ArcReading(name: "full", value: 65, low: 0, high: 100, precision: 0, design: "watch-full"),
]

private let wideReadings: [ArcReading] = [
  ArcReading(name: "pressure", value: 1018, low: 980, high: 1040, precision: 0, quantity: "pressure", unit: "hPa"),
  ArcReading(name: "decimals", value: 9.5, low: 7.4, high: 15.8),
]

@Suite("The arc of a round face renders")
struct WidgetRenderRoundArcTests {
  private static let scale: CGFloat = 8
  private static var output: URL? {
    ProcessInfo.processInfo.environment["WIDGET_RENDER_OUT"].map { URL(fileURLWithPath: $0, isDirectory: true) }
  }

  private func draw(_ reading: ArcReading, _ family: WidgetSizeClass = .accessoryCircular) throws -> WidgetDraw {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/designer/\(reading.design).json")
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: file))
    func answer(_ number: Double?) -> WidgetValue {
      number.map { WidgetValue(value: .number($0), quantity: reading.quantity, display: WidgetValueDisplay(unit: reading.unit, precision: reading.precision)) } ?? .missing()
    }
    let middle = ((reading.low ?? 0) + (reading.high ?? 0)) / 2
    let values = ["main": answer(reading.value), "min": answer(reading.low), "max": answer(reading.high), "z0": answer(middle)]
    return WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "it_IT"), languages: ["it"]).draw(family)
  }

  @Test("the arc at the sizes of the watch and of the lock screen", .enabled(if: Self.output != nil))
  @MainActor
  func faces() throws {
    guard let output = Self.output else { return }
    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    for reading in readings {
      let drawn = try draw(reading)
      for side in [42.0, 47, 50, 76] {
        for (look, mode) in [("colour", WidgetRenderingMode.fullColor), ("hue", .accented)] {
          let face = WidgetDrawView(draw: drawn).frame(width: side, height: side).clipShape(Circle())
          try save(face, mode, to: output.appendingPathComponent("arc-\(reading.name)-\(Int(side))-\(look).png"))
        }
      }
    }
  }

  @Test("the arc beside its value, on a rectangular face", .enabled(if: Self.output != nil))
  @MainActor
  func besideItsValue() throws {
    guard let output = Self.output else { return }
    try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
    for reading in wideReadings {
      let drawn = try draw(reading, .accessoryRectangular)
      for points in [CGSize(width: 150, height: 47), CGSize(width: 178, height: 56)] {
        for (look, mode) in [("colour", WidgetRenderingMode.fullColor), ("hue", .accented)] {
          let face = WidgetDrawView(draw: drawn).frame(width: points.width, height: points.height)
          try save(face, mode, to: output.appendingPathComponent("wide-\(reading.name)-\(Int(points.width))-\(look).png"))
        }
      }
    }
  }

  @MainActor
  private func save(_ face: some View, _ mode: WidgetRenderingMode, to url: URL) throws {
    let renderer = ImageRenderer(content: face.environment(\.colorScheme, .dark).environment(\.widgetRenderingMode, mode).background(Color.black))
    renderer.scale = Self.scale
    guard let image = renderer.cgImage, let png = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:]) else {
      throw RenderError.noImage(url.lastPathComponent)
    }
    try png.write(to: url)
  }
}
