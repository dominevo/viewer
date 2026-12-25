import CoreGraphics

/// The notified subject's path over the review frame, the same on the iPhone and on the watch: a line from where the
/// subject was first seen, marked by a dot, to where its box is, then dashed and with no dot where it went after the
/// picture. The boxes are drawn after it, on top.
public enum ReviewPathDrawing {
  /// The dark casing, half the line's width on each side: the line stays readable on a ground of its own colour.
  private static let casingColor = Palette.dark.background
  private static let casingOpacity = 0.55

  /// A dash and the hole after it, in widths of the line. The round caps take one width off the hole.
  private static let dash = (on: 2.0, off: 4.0)

  /// Both parts of a set's path. The dashed one goes first, so where they meet the solid line is whole.
  public static func draw(_ review: ReviewSet, in frame: ReviewRect, color: CGColor, width: Double, context: CGContext) {
    draw(review.pathAfter, in: frame, color: color, width: width, after: true, context: context)
    draw(review.path, in: frame, color: color, width: width, context: context)
  }

  /// `frame` is where the whole picture is drawn, the rectangle the boxes are laid out in. Under two points nothing is
  /// drawn. `after`: the part that follows the picture.
  static func draw(
    _ path: [ReviewPoint], in frame: ReviewRect, color: CGColor, width: Double, after: Bool = false, context: CGContext
  ) {
    guard path.count >= 2 else { return }
    let points = path.map { point -> CGPoint in
      let at = ReviewGeometry.viewPoint(of: point, in: frame)
      return CGPoint(x: at.x, y: at.y)
    }
    context.saveGState()
    context.setLineJoin(.round)
    context.setLineCap(.round)
    if after { context.setLineDash(phase: 0, lengths: [dash.on * width, dash.off * width]) }
    // One layer, so the casing of the dot and that of the line do not add up where they meet.
    context.saveGState()
    context.setAlpha(casingOpacity)
    context.beginTransparencyLayer(auxiliaryInfo: nil)
    let casing = CGColor(srgbRed: casingColor.red, green: casingColor.green, blue: casingColor.blue, alpha: 1)
    trace(points, color: casing, width: width * 2, dotRadius: after ? nil : width * 2.5, context: context)
    context.endTransparencyLayer()
    context.restoreGState()
    trace(points, color: color, width: width, dotRadius: after ? nil : width * 2, context: context)
    context.restoreGState()
  }

  private static func trace(_ points: [CGPoint], color: CGColor, width: Double, dotRadius: Double?, context: CGContext) {
    context.setStrokeColor(color)
    context.setFillColor(color)
    context.setLineWidth(width)
    context.addLines(between: points)
    context.strokePath()
    guard let dotRadius else { return }
    let start = points[0]
    context.fillEllipse(in: CGRect(x: start.x - dotRadius, y: start.y - dotRadius, width: dotRadius * 2, height: dotRadius * 2))
  }
}
