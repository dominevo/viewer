import XCTest

@testable import PushKitCore

/// The hub sends a value in the base unit of its quantity (`QUANTITY_BASE`): hPa for a pressure, kWh for an energy.
final class WidgetUnitsTests: XCTestCase {
  private let english = Locale(identifier: "en_US")

  private func shown(_ number: Double, _ quantity: String, hub: String, asked: String? = nil) -> String {
    WidgetFormatter.measurement(
      WidgetValue(value: .number(number), quantity: quantity, display: WidgetValueDisplay(unit: hub, precision: 1)),
      format: WidgetFormat(unit: asked, precision: nil), locale: english)
  }

  func testAPressureAndAnEnergyArriveInTheHubsBaseUnit() {
    XCTAssertEqual(shown(1018, "pressure", hub: "hPa"), "1018.0\u{00A0}hPa")
    XCTAssertEqual(shown(1018, "pressure", hub: "hPa", asked: "kPa"), "101.8\u{00A0}kPa")
    XCTAssertEqual(shown(2.5, "energy", hub: "kWh"), "2.5\u{00A0}kWh")
    XCTAssertEqual(shown(2.5, "energy", hub: "kWh", asked: "Wh"), "2500.0\u{00A0}Wh")
    XCTAssertEqual(shown(10, "speed", hub: "m/s", asked: "km/h"), "36.0\u{00A0}km/h")
  }

  func testAUnitOfAnotherQuantityIsNeverWrittenBesideTheNumber() {
    XCTAssertEqual(shown(12.5, "temperature", hub: "°C", asked: "kW"), "12.5°C")
    XCTAssertEqual(shown(61, "humidity", hub: "%", asked: "%"), "61.0%")
  }

  func testAFixedEndTypedInTheShownUnitMeetsAValueInTheBaseUnit() {
    let source = WidgetSource(
      key: "main", kind: .device, format: WidgetFormat(unit: "kPa", precision: nil), range: WidgetRange(min: .fixed(100), max: .fixed(104)))
    let value = WidgetValue(value: .number(1020), quantity: "pressure", display: WidgetValueDisplay(unit: "hPa", precision: 0))
    XCTAssertEqual(WidgetGauge.fraction(source: source, values: ["main": value]) ?? -1, 0.5, accuracy: 0.0001)
  }
}
