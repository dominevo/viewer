import XCTest

@testable import PushKitCore

/// The full ring as a whole round face (planning#1628): the picked icon over the number, and "%" beside it.
private struct NotARing: Error {}

final class WidgetFullRingFaceTests: XCTestCase {
  private func ring(_ name: String, unit: String = "%", number: Double? = 68, icon: String? = nil) throws -> (icon: String?, number: String) {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer/\(name).json")
    var json = try String(contentsOf: file, encoding: .utf8)
    if let icon { json = json.replacingOccurrences(of: #""icon": "thermometer""#, with: #""icon": "\#(icon)""#) }
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
    let value = WidgetValue(value: number.map { .number($0) }, quantity: nil, display: WidgetValueDisplay(unit: unit, precision: 0))
    let draw = WidgetInterpreter(design: design, data: WidgetData(values: ["main": value]), locale: Locale(identifier: "en_US"), languages: ["en"]).draw(.accessoryCircular)
    guard case .gauge(_, let look, _, _, .text(let text, _, _, _, _, _, _)?) = draw, look.fills else { throw NotARing() }
    return (look.icon, text)
  }

  func testOnlyAPickedIconIsDrawn() throws {
    XCTAssertEqual(try ring("watch-full-icon").icon, "thermometer")
    XCTAssertNil(try ring("watch-full").icon)
    XCTAssertNil(try ring("watch-full-icon", icon: "no-such-icon").icon, "no neutral circle in its place")
    XCTAssertNil(try ring("watch-ring").icon, "the open arc has its ends there")
  }

  func testPercentStandsWithTheNumber() throws {
    XCTAssertEqual(try ring("watch-full").number, "68%")
    XCTAssertEqual(try ring("watch-full", unit: "hPa").number, "68")
    XCTAssertEqual(try ring("watch-full", number: nil).number, WidgetFormatter.dash)
    XCTAssertEqual(try ring("watch-ring").number, "68")
  }
}
