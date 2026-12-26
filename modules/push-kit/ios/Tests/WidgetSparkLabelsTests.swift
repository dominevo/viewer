import XCTest

@testable import PushKitCore

/// The numbers beside a chart's extremes, on the cases the designer's preview runs too (`spark-labels.spec.ts`).
final class WidgetSparkLabelsTests: XCTestCase {
  private struct Case: Decodable {
    struct Expected: Decodable {
      let low: [Double]?
      let high: [Double]?
    }
    let name: String
    let points: [Double]
    let width: Double
    let height: Double
    let lowWidth: Double
    let highWidth: Double
    let text: Double
    let expected: Expected
  }

  func testEveryCaseIsPlacedAsThePreviewPlacesIt() throws {
    let file = URL(fileURLWithPath: "\(#filePath)").deletingLastPathComponent().appendingPathComponent("Fixtures/spark-labels.json")
    let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: file))
    XCTAssertGreaterThan(cases.count, 8)
    for one in cases {
      let low = try XCTUnwrap(one.points.min()), high = try XCTUnwrap(one.points.max())
      let line = one.points.enumerated().map { index, value in
        SparkLabels.Point(
          x: 3 + Double(index) / Double(one.points.count - 1) * (one.width - 6),
          y: high > low ? one.height - 3 - (value - low) / (high - low) * (one.height - 6) : one.height / 2)
      }
      let marks = try XCTUnwrap(WidgetSeries.extremes(one.points))
      let places = SparkLabels.places(
        line: line, width: one.width, height: one.height, low: marks.low, high: marks.high, lowWidth: one.lowWidth, highWidth: one.highWidth, text: one.text)
      for (place, expected) in [(places.low, one.expected.low), (places.high, one.expected.high)] {
        XCTAssertEqual(place == nil, expected == nil, one.name)
        guard let place, let expected else { continue }
        XCTAssertEqual(place.x, expected[0], accuracy: 0.011, one.name)
        XCTAssertEqual(place.y, expected[1], accuracy: 0.011, one.name)
      }
    }
  }
}
