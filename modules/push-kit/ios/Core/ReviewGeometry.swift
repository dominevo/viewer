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

  /// Whole inside this one; a hair over the edge is rounding.
  func contains(_ other: ReviewRect) -> Bool {
    other.x >= x - 0.001 && other.y >= y - 0.001 && other.x + other.width <= x + width + 0.001 && other.y + other.height <= y + height + 0.001
  }

  func overlaps(_ other: ReviewRect) -> Bool {
    x < other.x + other.width && other.x < x + width && y < other.y + other.height && other.y < y + height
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

  /// How much wider and taller than the box its crop is, so the object is seen with what is around it.
  private static let cropMargin = 1.3
  /// The least of the frame's height a crop shows: a tiny box is not blown up into a blur with no context.
  private static let cropMinHeight = 0.35

  /// The part of the frame that shows one object, in frame fractions, for a view whose width is `aspect` times its
  /// height: the whole box always, centred where the frame's edges allow. It is narrower or shorter than `aspect` only
  /// when the frame itself runs out. The full frame for a frame with no size.
  public static func crop(around bbox: ReviewBBox, imageWidth: Double, imageHeight: Double, aspect: Double) -> ReviewBBox {
    guard imageWidth > 0, imageHeight > 0, aspect > 0 else { return ReviewBBox(x: 0, y: 0, w: 1, h: 1) }
    let height = max(
      bbox.h * imageHeight * cropMargin, bbox.w * imageWidth * cropMargin / aspect, imageHeight * cropMinHeight)
    let w = min(height * aspect / imageWidth, 1)
    let h = min(height / imageHeight, 1)
    return ReviewBBox(
      x: min(max(bbox.x + bbox.w / 2 - w / 2, 0), 1 - w), y: min(max(bbox.y + bbox.h / 2 - h / 2, 0), 1 - h), w: w, h: h)
  }

  /// Where a view of a crop would draw the whole frame: boxes and zones, still in frame fractions, are laid out with it.
  public static func frameRect(crop: ReviewBBox, in fitted: ReviewRect) -> ReviewRect {
    guard crop.w > 0, crop.h > 0 else { return fitted }
    let width = fitted.width / crop.w
    let height = fitted.height / crop.h
    return ReviewRect(x: fitted.x - crop.x * width, y: fitted.y - crop.y * height, width: width, height: height)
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
