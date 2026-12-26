import Foundation

/// Where the numbers of a chart's lowest and highest point are written (planning#1628): beside their dots, inside the frame,
/// never on an end of the line, on the other dot or on the other number. The designer's preview places them by the same rule
/// (`spark-labels.ts`); both run the cases of `Tests/Fixtures/spark-labels.json`.
public enum SparkLabels {
  public struct Point: Equatable, Sendable {
    public let x: Double
    public let y: Double
    public init(x: Double, y: Double) {
      self.x = x
      self.y = y
    }
  }

  /// A label by its centre.
  public struct Place: Equatable, Sendable {
    public let x: Double
    public let y: Double
  }

  /// The radius of a dot, and the space between it and its number.
  public static let dot = 3.0
  static let gap = 2.0
  /// How far up or down a number may slide beside its dot to keep off the line, in shares of its height.
  static let slides = [0, -0.35, 0.35, -0.7, 0.7]

  /// The places of the two numbers; nil for one with no room, which is then not written. `widths` are the texts' own.
  public static func places(
    line: [Point], width: Double, height: Double, low: Int, high: Int, lowWidth: Double, highWidth: Double, text: Double
  ) -> (low: Place?, high: Place?) {
    guard let first = line.first, let last = line.last, line.indices.contains(low), line.indices.contains(high) else { return (nil, nil) }
    // The lowest looks after itself first on its right, the highest on its left, where the line has not climbed yet.
    let lowPlace = place(line, at: line[low], other: line[high], ends: [first, last], width, height, own: lowWidth, text, right: true, taken: nil)
    let highPlace = place(
      line, at: line[high], other: line[low], ends: [first, last], width, height, own: highWidth, text, right: false,
      taken: lowPlace.map { box($0, lowWidth, text) })
    return (lowPlace, highPlace)
  }

  private struct Box {
    let left: Double
    let top: Double
    let right: Double
    let bottom: Double

    func near(_ point: Point, _ reach: Double) -> Bool {
      point.x > left - reach && point.x < right + reach && point.y > top - reach && point.y < bottom + reach
    }

    func meets(_ other: Box) -> Bool { left < other.right && other.left < right && top < other.bottom && other.top < bottom }
  }

  private static func box(_ place: Place, _ width: Double, _ height: Double) -> Box {
    Box(left: place.x - width / 2, top: place.y - height / 2, right: place.x + width / 2, bottom: place.y + height / 2)
  }

  private static func place(
    _ line: [Point], at dot: Point, other: Point, ends: [Point], _ width: Double, _ height: Double, own: Double, _ text: Double, right: Bool, taken: Box?
  ) -> Place? {
    var best: (place: Place, cost: Double)?
    for side in right ? [1.0, -1.0] : [-1.0, 1.0] {
      for slide in slides {
        let y = min(max(dot.y + slide * text, text / 2), height - text / 2)
        let found = Place(x: dot.x + side * (Self.dot + gap + own / 2), y: y)
        let room = box(found, own, text)
        guard room.left >= 0, room.right <= width, room.top >= 0, room.bottom <= height, !room.near(other, Self.dot),
          !ends.contains(where: { $0 != dot && room.near($0, 1) }), !(taken.map(room.meets) ?? false)
        else { continue }
        let cost = covered(line, by: room)
        if cost < (best?.cost ?? .infinity) - 0.01 { best = (found, cost) }
      }
    }
    return best?.place
  }

  /// How much of the line runs under the box, in points, read at eight places of each stretch.
  private static func covered(_ line: [Point], by box: Box) -> Double {
    zip(line, line.dropFirst()).reduce(0) { sum, pair in
      let (a, b) = pair
      let length = ((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)).squareRoot()
      let inside = (0..<8).filter { step in
        let t = (Double(step) + 0.5) / 8
        return box.near(Point(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t), 0)
      }
      return sum + length * Double(inside.count) / 8
    }
  }
}
