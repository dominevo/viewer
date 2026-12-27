import XCTest

@testable import PushKitCore

/// The corner of a watch face (planning#1628), from the designs the designer writes (`Fixtures/designer`).
final class WidgetCornerTests: XCTestCase {
  private func design(_ name: String) throws -> WidgetDesign {
    let folder = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer")
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: folder.appendingPathComponent("\(name).json")))
  }

  private func reading(_ number: Double, unit: String = "°C", quantity: String = "temperature") -> WidgetValue {
    WidgetValue(value: .number(number), quantity: quantity, display: WidgetValueDisplay(unit: unit, precision: unit == "hPa" ? 0 : 1))
  }

  private func corner(_ name: String, _ values: [String: WidgetValue]) throws -> WidgetCorner {
    try XCTUnwrap(
      WidgetInterpreter(design: design(name), data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: ["en"]).corner(), name)
  }

  private var station: [String: WidgetValue] { ["main": reading(12.5), "min": reading(5), "max": reading(20)] }

  func testAStyleWithARangeIsACurvedGaugeWithItsEnds() throws {
    for name in ["watch-ring", "watch-full", "watch-bar", "watch-stack"] {
      let drawn = try corner(name, station)
      XCTAssertEqual(drawn.face, .text("12.5°"), name)
      XCTAssertEqual(drawn.gauge?.fraction ?? -1, 0.5, accuracy: 0.0001, name)
      XCTAssertEqual(drawn.gauge?.ends, DrawWholeEnds(low: "5", high: "20"), name)
    }
  }

  func testAStyleWithoutARangeHasTheUnitOrTheNameAsItsLabel() throws {
    let name = try design("watch-value").name
    XCTAssertEqual(try corner("watch-value", station), WidgetCorner(face: .text("12.5°"), gauge: nil, label: name, spoken: nil))
    let pressure = ["main": reading(1018, unit: "hPa", quantity: "pressure")]
    XCTAssertEqual(try corner("watch-value", pressure), WidgetCorner(face: .text("1018"), gauge: nil, label: "hPa · \(name)", spoken: nil))
    XCTAssertEqual(try corner("watch-value-no-unit", pressure).label, name)
    XCTAssertEqual(try corner("watch-line", ["main": reading(48, unit: "%", quantity: "humidity")]).face, .text("48.0%"))
    XCTAssertEqual(try corner("watch-value", [:]), WidgetCorner(face: .text(WidgetFormatter.dash), gauge: nil, label: name, spoken: nil))
    let list = try design("watch-list")
    let first = list.sources[0]
    XCTAssertEqual(try corner("watch-list", [first.key: reading(12.5)]).label, first.label)
  }

  /// Without one end there is no fraction to draw: the label is text, never a gauge at a made-up place.
  func testAMissingEndIsNoGauge() throws {
    let drawn = try corner("watch-ring", station.merging(["max": .missing()]) { $1 })
    XCTAssertNil(drawn.gauge)
    XCTAssertEqual(drawn.label, try design("watch-ring").name)
  }

  func testLongEndsAreWrittenWholeThenLeftOutTogether() throws {
    func ends(_ low: Double, _ high: Double, value: Double? = nil) throws -> DrawWholeEnds? {
      try XCTUnwrap(corner("watch-ring", ["main": reading(value ?? (low + high) / 2), "min": reading(low), "max": reading(high)]).gauge).ends
    }
    XCTAssertEqual(try ends(7.4, 15.8), DrawWholeEnds(low: "7.4", high: "15.8"))
    XCTAssertEqual(try ends(-12.5, 15.8), DrawWholeEnds(low: "-13", high: "16"))
    XCTAssertEqual(try ends(980.5, 1040.2), DrawWholeEnds(low: "981", high: "1040"))
    XCTAssertNil(try ends(9000, 12000))
    // The nearest whole ones, wherever the value is; there is no exact pair to keep, so how far they move does not count.
    XCTAssertEqual(try ends(-12.4, 15.8, value: -12.4), DrawWholeEnds(low: "-12", high: "16"))
    XCTAssertEqual(try ends(-12.4, -11.4), DrawWholeEnds(low: "-12", high: "-11"))
  }
}
