import CoreGraphics
import Foundation

// The weather icons as filled, two-tone glyphs. The shapes are the catalogue's own (`CatalogIcons`): this only says which part
// of an icon is the sun, the cloud or the rain, and which are bodies to fill. A spec checks that every part is named once.

public enum SkyTone: Equatable, Sendable { case sun, cloud, rain }

public struct SkyLayer: Equatable, Sendable {
  /// The catalogue icon the parts are of.
  public let key: String
  public let parts: [Int]
  public let tone: SkyTone
  /// A body (a disc, a cloud) is filled; rays and drops are lines.
  public let filled: Bool
}

public enum SkyGlyph {
  public static let keys = [
    "sun", "moon", "cloud", "cloud-sun", "cloud-moon", "cloud-fog", "cloud-drizzle", "cloud-rain", "cloud-rain-wind", "cloud-sun-rain",
    "cloud-moon-rain", "cloud-hail", "cloud-snow", "cloud-lightning", "snowflake", "wind",
  ]

  /// What a glyph is made of, back to front; nil for an icon that is not of the sky.
  public static func layers(_ key: String) -> [SkyLayer]? {
    func layer(_ parts: [Int], _ tone: SkyTone, filled: Bool = false, of other: String? = nil) -> SkyLayer {
      SkyLayer(key: other ?? key, parts: parts, tone: tone, filled: filled)
    }
    // The sun behind a cloud is the sun icon's own disc: the catalogue draws only the arc that shows.
    let disc = layer([0], .sun, filled: true, of: "sun")
    switch key {
    case "sun": return [disc, layer(Array(1...8), .sun)]
    case "moon": return [layer([0], .sun, filled: true)]
    case "cloud": return [layer([0], .cloud, filled: true)]
    case "cloud-sun": return [disc, layer(Array(0...4), .sun), layer([5], .cloud, filled: true)]
    case "cloud-sun-rain": return [disc, layer(Array(0...4), .sun), layer([5], .cloud, filled: true), layer([6, 7], .rain)]
    case "cloud-moon": return [layer([1], .sun, filled: true), layer([0], .cloud, filled: true)]
    case "cloud-moon-rain": return [layer([1], .sun, filled: true), layer([2], .cloud, filled: true), layer([0, 3], .rain)]
    case "cloud-fog": return [layer([0], .cloud, filled: true), layer([1, 2], .cloud)]
    case "cloud-rain", "cloud-rain-wind": return [layer([0], .cloud, filled: true), layer([1, 2, 3], .rain)]
    case "cloud-drizzle", "cloud-hail", "cloud-snow": return [layer([0], .cloud, filled: true), layer(Array(1...6), .rain)]
    case "cloud-lightning": return [layer([0], .cloud, filled: true), layer([1], .sun)]
    case "snowflake", "wind":
      let count = CatalogIcons.paths[key].flatMap { try? parts($0).count } ?? 0
      return [layer(Array(0..<count), key == "wind" ? .cloud : .rain)]
    default: return nil
    }
  }

  /// The separate strokes of an icon, in the order it draws them.
  static func parts(_ d: String) throws -> [[SVGPathSegment]] {
    try SVGPath.parse(d).reduce(into: [[SVGPathSegment]]()) { out, segment in
      if case .move = segment { out.append([segment]) } else if !out.isEmpty { out[out.count - 1].append(segment) }
    }.filter { $0.count > 1 }
  }

  /// A layer in the 24 box its icon was drawn in.
  public static func path(_ layer: SkyLayer) -> CGPath {
    let all = CatalogIcons.paths[layer.key].flatMap { try? parts($0) } ?? []
    return SVGPath.cgPath(layer.parts.filter { all.indices.contains($0) }.flatMap { all[$0] })
  }
}
