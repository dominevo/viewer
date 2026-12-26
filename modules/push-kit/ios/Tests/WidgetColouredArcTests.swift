import XCTest

@testable import PushKitCore

/// An arc coloured all along (planning#1628): by its zones on a round face, or by the choice of the person
/// (`bind: "main.range"`), from the designs the designer writes (`Fixtures/designer`).
final class WidgetColouredArcTests: XCTestCase {
  private func reading(_ number: Double, precision: Int = 1) -> WidgetValue {
    WidgetValue(value: .number(number), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: precision))
  }

  private func interpreter(_ name: String, _ values: [String: WidgetValue]) throws -> WidgetInterpreter {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer/\(name).json")
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: file))
    return WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: ["en"])
  }

  private var station: [String: WidgetValue] { ["main": reading(12.5), "min": reading(5, precision: 0), "max": reading(20, precision: 0)] }

  private func round(_ name: String, _ values: [String: WidgetValue]) throws -> (Double?, DrawGaugeLook) {
    guard case .gauge(let fraction, let look, _, _, _) = try interpreter(name, values).draw(.accessoryCircular) else {
      throw CocoaError(.coderInvalidValue)
    }
    return (fraction, look)
  }

  /// The same cases as `preview-metrics.spec.ts`.
  func testTheRoomOfTheMarkerIsCutOut() {
    func cut(_ cuts: [Double], _ marker: Double?) -> [[Double]] {
      let edges = [0] + cuts + [1]
      let bands = zip(edges, edges.dropFirst()).map { DrawGaugeZone(from: $0, to: $1, role: .info) }
      return GaugeFace.stretches(bands, marker: marker, reach: 0.1).map { [Double($0.band), $0.from, $0.to].map { ($0 * 10_000).rounded() / 10_000 } }
    }
    XCTAssertEqual(cut([], 0.5), [[0, 0, 0.4], [0, 0.6, 1]])
    XCTAssertEqual(cut([], 0), [[0, 0.1, 1]])
    XCTAssertEqual(cut([], 1), [[0, 0, 0.9]])
    XCTAssertEqual(cut([], nil), [[0, 0, 1]])
    XCTAssertEqual(cut([0.45, 0.55], 0.5), [[0, 0, 0.4], [2, 0.6, 1]])
    XCTAssertEqual(cut([0.5], 0.2), [[0, 0, 0.1], [0, 0.3, 0.5], [1, 0.5, 1]])
  }

  /// The choice changes the colouring only: the value, its place and the ends are those of the ring filled up to it.
  func testTheChoiceChangesOnlyTheColouring() throws {
    let (filledFraction, filled) = try round("watch-ring", station)
    let (fraction, look) = try round("watch-ring-coloured", station)
    XCTAssertEqual(fraction ?? -1, 0.5, accuracy: 0.0001)
    XCTAssertEqual(fraction, filledFraction)
    XCTAssertEqual([look.low, look.high], [filled.low, filled.high])
    XCTAssertTrue(look.coloured && look.marker)
    XCTAssertFalse(filled.coloured)
    XCTAssertEqual(look.arcBands(fraction: fraction).count, 1)
    XCTAssertTrue(filled.arcBands(fraction: filledFraction).isEmpty)
  }

  /// With no value, or a missing end, there is nothing to mark: the plain track.
  func testNoPlaceForTheValueIsThePlainTrack() throws {
    for lost in ["main", "max"] {
      let (fraction, look) = try round("watch-ring-coloured", station.merging([lost: .missing()]) { $1 })
      XCTAssertNil(fraction, lost)
      XCTAssertTrue(look.arcBands(fraction: fraction).isEmpty, lost)
    }
  }

  func testZonesOnARoundFaceAreBandsOfTheArc() throws {
    let (fraction, look) = try round("watch-zones", station.merging(["z0": reading(8)]) { $1 })
    let bands = look.arcBands(fraction: fraction)
    XCTAssertEqual(bands.count, 3)
    XCTAssertEqual(bands.first?.from, 0)
    XCTAssertEqual(bands.last?.to, 1)
    XCTAssertFalse(look.coloured)
  }

  func testTheCornerIsColouredToo() throws {
    XCTAssertEqual(try interpreter("watch-ring-coloured", station).corner()?.gauge?.look.coloured, true)
    XCTAssertEqual(try interpreter("watch-ring", station).corner()?.gauge?.look.coloured, false)
    XCTAssertEqual(try interpreter("watch-ring-coloured", station).corner()?.gauge?.ends, DrawWholeEnds(low: "5", high: "20"))
  }
}
