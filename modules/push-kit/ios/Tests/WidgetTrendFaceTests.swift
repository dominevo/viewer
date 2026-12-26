import XCTest

@testable import PushKitCore

/// The trend on the faces (planning#1628): the arrow and the change on a round one, the change beside the arrow on a wide one,
/// and neither when the hub answered no trend. The trees are those the designer writes and those it wrote before.
final class WidgetTrendFaceTests: XCTestCase {
  private func reading(_ delta: Double?) -> WidgetValue {
    WidgetValue(
      value: .number(12.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1),
      trend: delta.map { WidgetValueTrend(delta: $0, window: .h3, from: 12.5) })
  }

  private func design(_ name: String) throws -> WidgetDesign {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer/\(name).json")
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: file))
  }

  private func draw(_ design: WidgetDesign, _ size: WidgetSizeClass, _ delta: Double?) -> WidgetDraw {
    WidgetInterpreter(design: design, data: WidgetData(values: ["main": reading(delta)]), locale: Locale(identifier: "en_US"), languages: ["en"]).draw(size)
  }

  private func foot(_ name: String, _ delta: Double?) throws -> DrawFaceFoot? {
    guard case .faceValue(_, let foot) = draw(try design(name), .accessoryCircular, delta) else { return nil }
    return foot
  }

  func testTheArrowSaysWhichWayAndTheChangeHowMuch() throws {
    let accent = DrawInk.role(try design("watch-trend").style.paletteRole(state: nil))
    XCTAssertEqual(try foot("watch-trend", 1.2), .trend(icon: "trending-up", change: "1.2", ink: accent, spoken: "+1.2°C vs 3 h ago"))
    XCTAssertEqual(try foot("watch-trend", -1.2), .trend(icon: "trending-down", change: "1.2", ink: accent, spoken: "-1.2°C vs 3 h ago"))
    XCTAssertEqual(try foot("watch-trend", 0), .trend(icon: "move-right", change: "0.0", ink: accent, spoken: "0.0°C vs 3 h ago"))
    XCTAssertEqual(try foot("watch-trend", nil), .unit("°C"))
    XCTAssertEqual(try foot("watch-value", 1.2), .unit("°C"), "a plain value shows no trend")
  }

  /// The tree the designer wrote before had the arrow beside the value, with a flag no app reads on an icon.
  private func earlier() throws -> WidgetDesign {
    let json = #"""
      {"version":2,"place":"watch","id":"t","name":"Garden","families":["accessoryRectangular"],"tap":"open-app",
       "sources":[{"key":"main","kind":"device","deviceId":7,"cap":"weather-station","path":"temperature","trendWindow":"3h"}],
       "sizes":{"accessoryRectangular":{"kind":"column","children":[{"kind":"text","bind":"design.name","size":"s","ink":"muted"},
         {"kind":"row","space":"xs","align":"center","children":[{"kind":"value","bind":"main","size":"m","weight":"semibold"},{"kind":"icon","bind":"main.trendIcon","size":"s"}]}]}}}
      """#
    return try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(json.utf8))
  }

  func testAWideFaceWritesTheChangeAfterTheArrow() throws {
    for design in [try design("watch-trend"), try earlier()] {
      func row(_ delta: Double?) -> [String] {
        guard case .stack(_, _, _, _, let rows) = draw(design, .accessoryRectangular, delta), case .stack(_, _, _, _, let parts)? = rows.last else { return [] }
        return parts.map { part in
          switch part {
          case .text(let text, _, _, _, _, _, _): return text
          case .icon(let key, _, _): return key
          default: return "?"
          }
        }
      }
      XCTAssertEqual(row(1.2), ["12.5°C", "trending-up", "+1.2"])
      XCTAssertEqual(row(-1.2), ["12.5°C", "trending-down", "-1.2"])
      XCTAssertEqual(row(nil), ["12.5°C"])
    }
  }

  /// The three charts are a small line under a round face's number; without a history the unit is there as before.
  func testAChartIsASmallLineUnderARoundNumber() throws {
    func foot(_ name: String, series: [Double]?) throws -> DrawFaceFoot? {
      let value = WidgetValue(value: .number(12.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1), series: series)
      let draw = WidgetInterpreter(design: try design(name), data: WidgetData(values: ["main": value]), locale: Locale(identifier: "en_US"), languages: ["en"])
        .draw(.accessoryCircular)
      guard case .faceValue(_, let foot) = draw else { return nil }
      return foot
    }
    for name in ["watch-line", "watch-area", "watch-bars"] {
      let accent = DrawInk.role(try design(name).style.paletteRole(state: nil))
      XCTAssertEqual(try foot(name, series: [1, 3, 2]), .line([1, 3, 2], ink: accent), name)
      XCTAssertEqual(try foot(name, series: [1]), .unit("°C"), name)
      XCTAssertEqual(try foot(name, series: nil), .unit("°C"), name)
    }
    XCTAssertEqual(try foot("watch-extremes", series: [1, 3, 2]), .unit("°C"))
  }

  /// A change that cannot be read on the face is left to the arrow.
  func testALongChangeIsTooSmallOnTheSmallestFace() {
    XCTAssertGreaterThanOrEqual(42 * GaugeFace.trendLabel("1.2"), GaugeFace.legible)
    XCTAssertLessThan(42 * GaugeFace.trendLabel("1234.5"), GaugeFace.legible)
  }
}
