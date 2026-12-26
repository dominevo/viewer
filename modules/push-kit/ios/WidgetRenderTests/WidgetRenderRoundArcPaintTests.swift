import AppKit
import Foundation
import SwiftUI
import Testing
import WidgetKit

@testable import PushKitCore
@testable import WidgetViews

// What the round faces really paint (planning#1664), read back from the picture: in one hue, white on black, a point's
// brightness is the level it was painted at. The numbers are proved in `Tests/`; these prove the views use them.

@Suite("The paint of a round face")
@MainActor
struct WidgetRenderRoundArcPaintTests {
  private nonisolated static let scale = 8.0

  /// A drawn face of one hue, asked for its brightness in points.
  private struct Picture {
    let image: NSBitmapImageRep

    func level(x: Double, y: Double) -> Double {
      Double(image.colorAt(x: Int(x * scale), y: Int(y * scale))?.redComponent ?? 0)
    }

    /// The level on the middle of the arc of a face `side` wide, at an angle clockwise from the right.
    func onArc(_ degrees: Double, side: Double) -> Double {
      let radius = side * (1 - GaugeFace.line) / 2, angle = degrees * .pi / 180
      return level(x: side / 2 + radius * cos(angle), y: side / 2 + radius * sin(angle))
    }

    /// The brightest point of a rectangle.
    func brightest(x: ClosedRange<Double>, y: ClosedRange<Double>) -> Double {
      stride(from: y.lowerBound, through: y.upperBound, by: 1 / scale).reduce(0) { most, row in
        stride(from: x.lowerBound, through: x.upperBound, by: 1 / scale).reduce(most) { max($0, level(x: $1, y: row)) }
      }
    }
  }

  private func picture(
    _ name: String, value: Double? = 12.5, low: Double? = 5, high: Double? = 20, family: WidgetSizeClass = .accessoryCircular,
    points: CGSize = CGSize(width: 50, height: 50)
  ) throws -> Picture {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().deletingLastPathComponent()
      .appendingPathComponent("Tests/Fixtures/designer/\(name).json")
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: file))
    func answer(_ number: Double?) -> WidgetValue {
      number.map { WidgetValue(value: .number($0), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1)) } ?? .missing()
    }
    let values = ["main": answer(value), "min": answer(low), "max": answer(high), "z0": answer(12.5)]
    let drawn = WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: ["en"]).draw(family)
    let renderer = ImageRenderer(
      content: WidgetDrawView(draw: drawn).frame(width: points.width, height: points.height).environment(\.colorScheme, .dark)
        .environment(\.widgetRenderingMode, .accented).background(Color.black))
    renderer.scale = Self.scale
    return Picture(image: NSBitmapImageRep(cgImage: try #require(renderer.cgImage)))
  }

  private func isNear(_ level: Double, _ expected: Double) -> Bool { abs(level - expected) < 0.03 }

  @Test("the arc has the wide gap of a face, its fill is full and its empty part bright")
  func arc() throws {
    let face = try picture("watch-ring")
    // The arc of any other gauge starts at 135 degrees: there is nothing there before the 152.5 of a face.
    #expect(face.onArc(140, side: 50) < 0.03)
    #expect(face.onArc(40, side: 50) < 0.03)
    #expect(isNear(face.onArc(156, side: 50), 1))
    #expect(isNear(face.onArc(220, side: 50), 1))
    #expect(isNear(face.onArc(320, side: 50), DrawInk.faceTrackLevel))
    #expect(isNear(face.onArc(24, side: 50), DrawInk.faceTrackLevel))
  }

  @Test("the marker is set apart by a gap on both sides, on a filled arc, a coloured one and one of zones", arguments: ["watch-ring", "watch-ring-coloured", "watch-zones"])
  func marker(_ design: String) throws {
    let face = try picture(design)
    #expect(isNear(face.onArc(270, side: 50), 1))
    #expect(face.onArc(259, side: 50) < 0.03)
    #expect(face.onArc(281, side: 50) < 0.03)
  }

  @Test("with no value, or an end missing, the track has the lower level and no gap")
  func plainTrack() throws {
    for face in [try picture("watch-ring", value: nil), try picture("watch-ring", high: nil)] {
      for degrees in [156.0, 220, 259, 270, 281, 320] { #expect(isNear(face.onArc(degrees, side: 50), DrawInk.faceShadeLevel), "\(degrees)") }
    }
  }

  @Test("the bands of the zones start from the level a dimmed face still shows")
  func zones() throws {
    let face = try picture("watch-zones")
    #expect(isNear(face.onArc(200, side: 50), DrawInk.faceZoneLevel(0, of: 2)))
    #expect(isNear(face.onArc(340, side: 50), DrawInk.faceZoneLevel(1, of: 2)))
  }

  @Test("the ends under the arc are as bright as the value")
  func ringEnds() throws {
    let face = try picture("watch-ring")
    let row = 50 * GaugeFace.labelCenter
    for half in [13.0...24.0, 26.0...37.0] { #expect(face.brightest(x: half, y: (row - 3)...(row + 3)) > 0.97, "\(half)") }
  }

  @Test("the minimum and the maximum over and under the value are as bright as it is")
  func rowEnds() throws {
    let face = try picture("watch-stack")
    for offset in [-GaugeFace.rowOffset, 0, GaugeFace.rowOffset] {
      let row = 50 * (0.5 + offset)
      #expect(face.brightest(x: 10...40, y: (row - 3)...(row + 3)) > 0.97, "\(offset)")
    }
  }

  @Test("an arc beside its value writes ends that read well there, and leaves the others to the text")
  func beside() throws {
    let points = CGSize(width: 178, height: 56), side = GaugeFace.ringBeside
    // The arc is centred in the height of the row.
    let row = (points.height - side) / 2 + side * GaugeFace.labelCenter
    func ends(_ low: Double, _ high: Double, value: Double) throws -> Double {
      try picture("watch-ring", value: value, low: low, high: high, family: .accessoryRectangular, points: points).brightest(x: 14...38, y: (row - 2)...(row + 3))
    }
    #expect(try ends(7.4, 15.8, value: 9.5) > 0.97)
    #expect(try ends(980, 1040, value: 1018) < 0.03)
  }
}
