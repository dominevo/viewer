import XCTest

@testable import PushKitCore

/// What a screen reader says where a face writes less than it shows (planning#1628), from the designs the designer writes.
final class WidgetSpokenTests: XCTestCase {
  private func design(_ name: String, label: String? = nil) throws -> WidgetDesign {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer/\(name).json")
    var json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
    if let label, var sources = json["sources"] as? [[String: Any]] {
      sources[0]["label"] = label
      json["sources"] = sources
    }
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: JSONSerialization.data(withJSONObject: json))
  }

  private func reading(_ number: Double?, unit: String = "°C", quantity: String = "temperature", series: [Double]? = nil, today: WidgetValueToday? = nil) -> WidgetValue {
    WidgetValue(
      value: number.map { .number($0) }, quantity: quantity, display: WidgetValueDisplay(unit: unit, precision: unit == "hPa" ? 0 : 1), series: series, today: today)
  }

  private func interpreter(_ design: WidgetDesign, _ values: [String: WidgetValue], _ language: String = "en") -> WidgetInterpreter {
    WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: [language])
  }

  private func pressure(_ low: Double, _ now: Double, _ high: Double) -> [String: WidgetValue] {
    ["min": low, "main": now, "max": high].mapValues { reading($0, unit: "hPa", quantity: "pressure") }
  }

  private var station: [String: WidgetValue] { ["main": reading(12.5), "min": reading(5), "max": reading(20)] }

  func testTheCornerGaugeSaysItsNameUnitAndRange() throws {
    let drawn = try XCTUnwrap(interpreter(design("watch-ring", label: "Barometer"), pressure(980, 1018, 1040)).corner())
    XCTAssertEqual(drawn.spoken, DrawSpoken(label: "Barometer", value: "1018\u{00A0}hPa, minimum 980\u{00A0}hPa, maximum 1040\u{00A0}hPa"))
  }

  func testTheCornerSaysARangeItIsTooSmallToWrite() throws {
    let drawn = try XCTUnwrap(interpreter(design("watch-ring"), pressure(9000, 10500, 12000)).corner())
    XCTAssertNil(try XCTUnwrap(drawn.gauge).ends)
    XCTAssertEqual(drawn.spoken?.value, "10500\u{00A0}hPa, minimum 9000\u{00A0}hPa, maximum 12000\u{00A0}hPa")
  }

  func testARoundGaugeIsOneReading() throws {
    for name in ["watch-ring", "watch-full", "watch-zones", "watch-ring-coloured"] {
      guard case .gauge(_, let look, _, _, _) = interpreter(try design(name), station).draw(.accessoryCircular) else { return XCTFail(name) }
      XCTAssertEqual(look.spoken, DrawSpoken(label: try design(name).name, value: "12.5°C, minimum 5°C, maximum 20°C"), name)
    }
    let missing = interpreter(try design("watch-ring"), station.merging(["max": .missing()]) { $1 }).draw(.accessoryCircular)
    guard case .gauge(_, let look, _, _, _) = missing else { return XCTFail("a ring") }
    XCTAssertEqual(look.spoken?.value, "12.5°C, minimum 5°C", "an end with no answer is not named")
  }

  func testABarBesideItsValueSaysOnlyItsRange() throws {
    func looks(_ draw: WidgetDraw) -> [DrawGaugeLook] {
      switch draw {
      case .stack(_, _, _, _, let children): return children.flatMap(looks)
      case .gauge(_, let look, _, _, _): return [look]
      default: return []
      }
    }
    XCTAssertEqual(
      looks(interpreter(try design("home-bar"), station, "it").draw(.small)).map(\.spoken), [DrawSpoken(label: "minimo 5°C, massimo 20°C", value: "")])
  }

  func testTheThreeRowsAreOneReading() throws {
    guard case .faceRows(_, _, _, let words) = interpreter(try design("watch-stack"), station).draw(.accessoryCircular) else { return XCTFail("three rows") }
    XCTAssertEqual(words?.value, "12.5°C, minimum 5°C, maximum 20°C")
  }

  func testAnArrowBesideAnEndSaysWhichEndItIs() throws {
    func said(_ draw: WidgetDraw) -> [String] {
      guard case .stack(_, _, _, let box, let children) = draw else { return [] }
      return [box.accessibility].compactMap { $0 } + children.flatMap(said)
    }
    let day = ["main": reading(12.5, today: WidgetValueToday(min: -8.2, max: 16.4))]
    for (name, size) in [("watch-value-today", WidgetSizeClass.accessoryRectangular), ("home-value-today", .small), ("watch-stack-today", .accessoryRectangular)] {
      XCTAssertEqual(said(interpreter(try design(name), day).draw(size)), ["minimum -8.2°C", "maximum 16.4°C"], name)
    }
  }

  func testTheExtremesSayWhichIsWhich() throws {
    func sparks(_ draw: WidgetDraw) -> [DrawSparkline] {
      switch draw {
      case .stack(_, _, _, _, let children): return children.flatMap(sparks)
      case .sparkline(let spark, _, _): return [spark]
      default: return []
      }
    }
    let spark = try XCTUnwrap(sparks(interpreter(try design("home-extremes"), ["main": reading(12.5, series: [9, 7.1, 14.8, 12])]).draw(.medium)).first)
    XCTAssertEqual(spark.low?.spoken, "minimum 7.1°C")
    XCTAssertEqual(spark.high?.spoken, "maximum 14.8°C")
  }
}
