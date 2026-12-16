import UIKit

/// A catalog icon as a template image: the generated path (`CatalogIcons`) stroked the way lucide draws it, 2 wide in
/// the 24 box with round caps and joins. Cells tint it, so the image carries no colour.
enum CatalogIconImage {
  private static var cache: [String: UIImage] = [:]

  static func image(for key: String, side: CGFloat) -> UIImage? {
    let id = "\(key)@\(side)"
    if let cached = cache[id] { return cached }
    // The coordinator has already logged a key that cannot be drawn and swapped in the neutral one; this is the
    // last line, so a cell never ends up with an empty glyph.
    guard let path = CatalogIcons.path(for: key) ?? CatalogIcons.path(for: ControlIcon.neutralKey) else { return nil }
    let box: CGFloat = 24
    let scale = side / box
    let image = UIGraphicsImageRenderer(size: CGSize(width: side, height: side)).image { context in
      let cg = context.cgContext
      cg.scaleBy(x: scale, y: scale)
      cg.setStrokeColor(UIColor.black.cgColor)
      cg.setLineWidth(2)
      cg.setLineCap(.round)
      cg.setLineJoin(.round)
      cg.addPath(path)
      cg.strokePath()
    }.withRenderingMode(.alwaysTemplate)
    cache[id] = image
    return image
  }
}
