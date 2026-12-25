import Foundation

/// Where the name of each zone goes over the review picture (planning#1499): a pill centred on a point that is really inside
/// its zone, whole inside the picture, and over no other name.
public enum ReviewZoneNames {
  public struct Name: Equatable {
    /// The zone's outline in view points, as it is drawn.
    public let outline: [ReviewPoint]
    /// The pill's own size, name and padding included.
    public let width: Double
    public let height: Double
    public init(outline: [ReviewPoint], width: Double, height: Double) {
      self.outline = outline
      self.width = width
      self.height = height
    }
  }

  private struct Spot {
    let centre: ReviewPoint
    /// How far the outline is, in halves of the pill, so a wide name asks for more room sideways; where that is the same,
    /// the plain distance counts a little and brings the name to the middle.
    let room: Double
  }

  /// Lines across a zone on which places are tried, and places on each stretch of a line that is inside it.
  /// Odd, so the middle is one of them.
  private static let lines = 25
  private static let steps = 13
  /// Between two names.
  private static let gap = 2.0

  /// One pill per name, in the names' order; nil for one that has no place left. The smallest zone chooses first, it has
  /// the fewest places. A name keeps off the `boxes` when its zone has room elsewhere: the object is what is judged.
  public static func place(_ names: [Name], in picture: ReviewRect, avoiding boxes: [ReviewRect] = []) -> [ReviewRect?] {
    var placed = [ReviewRect?](repeating: nil, count: names.count)
    let order = names.indices.sorted { (area(names[$0].outline), $0) < (area(names[$1].outline), $1) }
    for index in order {
      let taken = placed.compactMap { $0 }.map { $0.expanded(by: gap) }
      placed[index] = pill(for: names[index], in: picture, taken: taken, boxes: boxes)
    }
    return placed
  }

  private static func pill(for name: Name, in picture: ReviewRect, taken: [ReviewRect], boxes: [ReviewRect]) -> ReviewRect? {
    guard name.width > 0, name.height > 0, name.width <= picture.width, name.height <= picture.height else { return nil }
    let spots = spots(in: name).map { (spot: $0, pill: rect(around: $0.centre, name)) }
    let whole = spots.filter { picture.contains($0.pill) && !overlaps($0.pill, taken) }
    guard let middle = spots.max(by: { $0.spot.room < $1.spot.room })?.pill ?? bounds(of: name.outline).map({ rect(around: $0, name) })
    else { return nil }
    // Between places with the same room, the one nearer to where the name would be alone.
    func score(_ place: (spot: Spot, pill: ReviewRect)) -> Double {
      place.spot.room - 0.02 * hypot(place.pill.x - middle.x, place.pill.y - middle.y) / name.height
    }
    let best = { (found: [(spot: Spot, pill: ReviewRect)]) in found.max { score($0) < score($1) }?.pill }
    if let found = best(whole.filter { !overlaps($0.pill, boxes) }) ?? best(whole) { return found }
    // The zone has no room of its own (a strip along the edge, or names stacked in one small zone): next to its middle.
    return nearest(to: middle, in: picture, taken: taken)
  }

  /// The free place closest to `wanted`, on a grid of half pills over the picture.
  private static func nearest(to wanted: ReviewRect, in picture: ReviewRect, taken: [ReviewRect]) -> ReviewRect? {
    let right = picture.x + picture.width - wanted.width
    let bottom = picture.y + picture.height - wanted.height
    let first = ReviewRect(
      x: min(max(wanted.x, picture.x), right), y: min(max(wanted.y, picture.y), bottom), width: wanted.width, height: wanted.height)
    let columns = Array(stride(from: picture.x, through: right, by: wanted.width / 2)) + [first.x, right]
    let rows = Array(stride(from: picture.y, through: bottom, by: wanted.height / 2)) + [first.y, bottom]
    let places = rows.flatMap { y in columns.map { ReviewRect(x: $0, y: y, width: wanted.width, height: wanted.height) } }
    func distance(_ rect: ReviewRect) -> Double { hypot(rect.x - first.x, rect.y - first.y) }
    return ([first] + places).filter { !overlaps($0, taken) }.min { distance($0) < distance($1) }
  }

  // MARK: inside a zone

  /// Points inside the zone: on each line across it, those between an odd crossing of the outline and the next one, so a
  /// concave zone never yields a point in its notch.
  private static func spots(in name: Name) -> [Spot] {
    let edges = Array(zip(name.outline, name.outline.dropFirst() + name.outline.prefix(1)))
    guard let low = name.outline.map(\.y).min(), let high = name.outline.map(\.y).max(), high > low else { return [] }
    return (0..<lines).flatMap { line -> [Spot] in
      let y = low + (high - low) * (Double(line) + 0.5) / Double(lines)
      let crossings = edges.compactMap { from, to -> Double? in
        guard (from.y > y) != (to.y > y) else { return nil }
        return from.x + (y - from.y) / (to.y - from.y) * (to.x - from.x)
      }.sorted()
      return stride(from: 0, to: crossings.count - 1, by: 2).flatMap { at -> [Spot] in
        let (left, right) = (crossings[at], crossings[at + 1])
        guard right > left else { return [] }
        return (0..<steps).map { step in
          let centre = ReviewPoint(x: left + (right - left) * (Double(step) + 0.5) / Double(steps), y: y)
          return Spot(centre: centre, room: room(around: centre, edges: edges, name))
        }
      }
    }
  }

  private static func room(around centre: ReviewPoint, edges: [(ReviewPoint, ReviewPoint)], _ name: Name) -> Double {
    distance(from: centre, to: edges, unit: (name.width / 2, name.height / 2))
      + 0.05 * distance(from: centre, to: edges, unit: (name.height / 2, name.height / 2))
  }

  /// To the nearest edge, each axis measured in its own unit.
  private static func distance(from centre: ReviewPoint, to edges: [(ReviewPoint, ReviewPoint)], unit: (x: Double, y: Double)) -> Double {
    func scaled(_ point: ReviewPoint) -> (x: Double, y: Double) { ((point.x - centre.x) / unit.x, (point.y - centre.y) / unit.y) }
    return edges.map { from, to in
      let (a, b) = (scaled(from), scaled(to))
      let (dx, dy) = (b.x - a.x, b.y - a.y)
      let length = dx * dx + dy * dy
      let along = length > 0 ? min(max(-(a.x * dx + a.y * dy) / length, 0), 1) : 0
      return hypot(a.x + along * dx, a.y + along * dy)
    }.min() ?? 0
  }

  // MARK: rectangles

  private static func rect(around centre: ReviewPoint, _ name: Name) -> ReviewRect {
    ReviewRect(x: centre.x - name.width / 2, y: centre.y - name.height / 2, width: name.width, height: name.height)
  }

  private static func overlaps(_ rect: ReviewRect, _ others: [ReviewRect]) -> Bool { others.contains(where: rect.overlaps) }

  /// The middle of the outline's own rectangle; only for a zone with no area.
  private static func bounds(of outline: [ReviewPoint]) -> ReviewPoint? {
    guard let left = outline.map(\.x).min(), let right = outline.map(\.x).max(), let top = outline.map(\.y).min(),
      let bottom = outline.map(\.y).max()
    else { return nil }
    return ReviewPoint(x: (left + right) / 2, y: (top + bottom) / 2)
  }

  private static func area(_ outline: [ReviewPoint]) -> Double {
    abs(zip(outline, outline.dropFirst() + outline.prefix(1)).reduce(0) { $0 + $1.0.x * $1.1.y - $1.1.x * $1.0.y }) / 2
  }
}
