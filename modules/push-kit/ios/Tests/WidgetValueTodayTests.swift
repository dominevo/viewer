import XCTest

@testable import PushKitCore

/// The day's minimum and maximum under a plain value (planning#1628), from the tree the designer writes.
final class WidgetValueTodayTests: XCTestCase {
  private func texts(_ name: String, _ size: WidgetSizeClass, _ today: WidgetValueToday?, languages: [String] = ["en"]) throws -> [String] {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/designer/\(name).json")
    let design = try JSONDecoder.widget().decode(WidgetDesign.self, from: Data(contentsOf: file))
    let value = WidgetValue(value: .number(12.5), quantity: "temperature", display: WidgetValueDisplay(unit: "°C", precision: 1), today: today)
    func words(_ draw: WidgetDraw) -> [String] {
      switch draw {
      case .stack(_, _, _, _, let children): return children.flatMap(words)
      case .text(let text, _, _, _, _, _, _): return [text]
      default: return []
      }
    }
    return words(WidgetInterpreter(design: design, data: WidgetData(values: ["main": value]), locale: Locale(identifier: "en_US"), languages: languages).draw(size))
  }

  func testTheTwoNumbersStandUnderTheValue() throws {
    let day = WidgetValueToday(min: -8.2, max: 16.4)
    for (name, size) in [("watch-value-today", WidgetSizeClass.accessoryRectangular), ("home-value-today", .small), ("home-value-today", .medium)] {
      XCTAssertEqual(try texts(name, size, day), ["Temperature", "12.5°C", "-8.2", "16.4"], "\(name) \(size)")
    }
    // A day with one reading only has the same number twice: it is an answer, not a missing one.
    XCTAssertEqual(try texts("watch-value-today", .accessoryRectangular, WidgetValueToday(min: 9, max: 9)).count, 4)
  }

  func testADayWithNoAnswerIsWordsNeverANumber() throws {
    XCTAssertEqual(try texts("watch-value-today", .accessoryRectangular, nil), ["Temperature", "12.5°C", "Today: not available"])
    XCTAssertEqual(try texts("home-value-today", .small, nil, languages: ["it"]), ["Temperature", "12.5°C", "Oggi: non disponibili"])
    XCTAssertEqual(try texts("watch-value", .accessoryRectangular, nil), ["Temperature", "12.5°C"], "a design that did not ask says nothing")
  }
}
