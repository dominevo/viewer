import Foundation

/// A rectangle in view points.
public struct ReviewRect: Equatable {
  public let x: Double
  public let y: Double
  public let width: Double
  public let height: Double
  public init(x: Double, y: Double, width: Double, height: Double) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }

  func contains(_ point: ReviewPoint) -> Bool {
    point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height
  }

  func expanded(by amount: Double) -> ReviewRect {
    ReviewRect(x: x - amount, y: y - amount, width: width + 2 * amount, height: height + 2 * amount)
  }
}

/// Where the frame sits in its view and how its fractions map to view points. The picture is drawn aspect-fit, so the
/// boxes follow the picture, not the view; every conversion goes through here.
public enum ReviewGeometry {
  /// The part of a view of `size` (width, height) the frame covers under aspect-fit, centred. Zero-sized inputs give
  /// the empty rect at the origin.
  public static func fitted(imageWidth: Double, imageHeight: Double, viewWidth: Double, viewHeight: Double) -> ReviewRect {
    guard imageWidth > 0, imageHeight > 0, viewWidth > 0, viewHeight > 0 else {
      return ReviewRect(x: 0, y: 0, width: 0, height: 0)
    }
    let scale = min(viewWidth / imageWidth, viewHeight / imageHeight)
    let width = imageWidth * scale
    let height = imageHeight * scale
    return ReviewRect(x: (viewWidth - width) / 2, y: (viewHeight - height) / 2, width: width, height: height)
  }

  public static func viewRect(of bbox: ReviewBBox, in fitted: ReviewRect) -> ReviewRect {
    ReviewRect(
      x: fitted.x + bbox.x * fitted.width, y: fitted.y + bbox.y * fitted.height, width: bbox.w * fitted.width,
      height: bbox.h * fitted.height)
  }

  public static func viewPoint(of point: ReviewPoint, in fitted: ReviewRect) -> ReviewPoint {
    ReviewPoint(x: fitted.x + point.x * fitted.width, y: fitted.y + point.y * fitted.height)
  }

  /// The fractions of a view point, or nil outside the picture.
  public static func fraction(of point: ReviewPoint, in fitted: ReviewRect) -> ReviewPoint? {
    guard fitted.width > 0, fitted.height > 0, fitted.contains(point) else { return nil }
    return ReviewPoint(x: (point.x - fitted.x) / fitted.width, y: (point.y - fitted.y) / fitted.height)
  }

  /// A finger is wider than a thin box: a box counts as touched within this many points of its edge.
  public static let touchSlop: Double = 8

  /// The box under a touch: of those that contain it (within `slop`), the smallest by area wins, so a small box inside a
  /// big one stays reachable. Equal areas go to the earlier box. nil when none is touched.
  public static func hit(
    _ point: ReviewPoint, boxes: [ReviewBox], in fitted: ReviewRect, slop: Double = touchSlop
  ) -> String? {
    var best: (id: String, area: Double)?
    for box in boxes {
      let rect = viewRect(of: box.bbox, in: fitted)
      guard rect.expanded(by: slop).contains(point) else { continue }
      if let current = best, box.bbox.area >= current.area { continue }
      best = (box.id, box.bbox.area)
    }
    return best?.id
  }
}
