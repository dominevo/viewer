import CoreGraphics

/// The notified subject's path over the review frame, the same on the iPhone and on the watch: a line from where the
/// subject was first seen, marked by a dot, to where its box is. The boxes are drawn after it, on top.
public enum ReviewPathDrawing {
  /// The dark casing, half the line's width on each side: the line stays readable on a ground of its own colour.
  private static let casingColor = Palette.dark.background
  private static let casingOpacity = 0.55

  /// `frame` is where the whole picture is drawn, the rectangle the boxes are laid out in. Under two points nothing is
  /// drawn.
  public static func draw(_ path: [ReviewPoint], in frame: ReviewRect, color: CGColor, width: Double, context: CGContext) {
    guard path.count >= 2 else { return }
    let points = path.map { point -> CGPoint in
      let at = ReviewGeometry.viewPoint(of: point, in: frame)
      return CGPoint(x: at.x, y: at.y)
    }
    context.saveGState()
    context.setLineJoin(.round)
    context.setLineCap(.round)
    // One layer, so the casing of the dot and that of the line do not add up where they meet.
    context.saveGState()
    context.setAlpha(casingOpacity)
    context.beginTransparencyLayer(auxiliaryInfo: nil)
    let casing = CGColor(srgbRed: casingColor.red, green: casingColor.green, blue: casingColor.blue, alpha: 1)
    trace(points, color: casing, width: width * 2, dotRadius: width * 2.5, context: context)
    context.endTransparencyLayer()
    context.restoreGState()
    trace(points, color: color, width: width, dotRadius: width * 2, context: context)
    context.restoreGState()
  }

  private static func trace(_ points: [CGPoint], color: CGColor, width: Double, dotRadius: Double, context: CGContext) {
    context.setStrokeColor(color)
    context.setFillColor(color)
    context.setLineWidth(width)
    context.addLines(between: points)
    context.strokePath()
    let start = points[0]
    context.fillEllipse(in: CGRect(x: start.x - dotRadius, y: start.y - dotRadius, width: dotRadius * 2, height: dotRadius * 2))
  }
}
