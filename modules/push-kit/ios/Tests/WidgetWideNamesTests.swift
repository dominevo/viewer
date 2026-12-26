import XCTest

@testable import PushKitCore

/// The names a rectangular face writes only where they fit (planning#1628).
final class WidgetWideNamesTests: XCTestCase {
  private func draw(_ name: String, today: WidgetValueToday? = nil) throws -> WidgetDraw {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer/\(name).json")
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: file))
    let value = WidgetValue(value: .number(12.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1), today: today)
    let values = Dictionary(uniqueKeysWithValues: design.sources.map { ($0.key, value) })
    return WidgetInterpreter(design: design, data: WidgetData(values: values), locale: Locale(identifier: "en_US"), languages: ["en"]).draw(.accessoryRectangular)
  }

  private func words(_ draw: WidgetDraw) -> [String] {
    switch draw {
    case .stack(_, _, _, _, let children), .grid(_, _, _, let children): return children.flatMap(words)
    case .text(let text, _, _, _, _, _): return [text]
    default: return []
    }
  }

  private func choices(_ draw: WidgetDraw) -> [[String]] {
    switch draw {
    case .fitting(let choices): return choices.map(words)
    case .stack(_, _, _, _, let children): return children.flatMap(choices)
    default: return []
    }
  }

  func testTheThreeRowsPutTheNameBesideTheValueWhenItFits() throws {
    XCTAssertEqual(choices(try draw("watch-stack")), [["12.5°C", "Temperature"], ["12.5°C"]])
  }

  func testAValueThatAlreadyHasItsNameIsLeftAlone() throws {
    let day = WidgetValueToday(min: 5, max: 20)
    for name in ["watch-value", "watch-value-today", "watch-bar", "watch-zones"] { XCTAssertEqual(choices(try draw(name, today: day)), [], name) }
  }
}
