import UIKit

/// The bucket drawn as a round avatar: its own image when it is in the app group, else its glyph in white on a disc
/// of its colour, else the first letter of its name on that disc (`BucketAvatarPlan`).
///
/// The disc's colour is the bucket's identity hash (`BucketIdentity.rgb`): deliberately per bucket, so it is not a palette
/// token. The ink on it is, and it is the same in both appearances.
enum BucketAvatar {
  private static let onPicture = UIColor(
    red: Palette.dark.onPicture.red, green: Palette.dark.onPicture.green, blue: Palette.dark.onPicture.blue, alpha: 1)

  static func pngData(for bucket: BucketIdentity, store: BucketImageStore? = nil, side: CGFloat = 120) -> Data? {
    let size = CGSize(width: side, height: side)
    guard var plan = BucketAvatarPlan.plan(for: bucket, store: store) else { return nil }
    if case .picture(let file) = plan, UIImage(contentsOfFile: file.path) == nil {
      // A cached file that will not decode: the glyph when the bucket has one, else the initial.
      guard let next = BucketAvatarPlan.plan(for: bucket, store: store, skippingPicture: true) else { return nil }
      plan = next
    }
    switch plan {
    case .picture(let file):
      guard let picture = UIImage(contentsOfFile: file.path) else { return nil }
      return UIGraphicsImageRenderer(size: size).image { _ in
        UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).addClip()
        picture.draw(in: aspectFill(picture.size, in: size))
      }.pngData()
    case .glyph(let glyph):
      let configuration = UIImage.SymbolConfiguration(pointSize: side * 0.46, weight: .semibold)
      guard
        let symbol = UIImage(systemName: glyph.symbolName, withConfiguration: configuration)?
          .withTintColor(onPicture, renderingMode: .alwaysOriginal)
      else { return nil }
      return disc(bucket, side: side) { _ in
        let fitted = symbol.size
        symbol.draw(
          in: CGRect(
            x: (side - fitted.width) / 2, y: (side - fitted.height) / 2, width: fitted.width, height: fitted.height))
      }
    case .initial(let letter):
      return disc(bucket, side: side) { _ in
        let text = NSAttributedString(
          string: String(letter),
          attributes: [
            .font: UIFont.systemFont(ofSize: side * 0.5, weight: .semibold), .foregroundColor: onPicture,
          ])
        let fitted = text.size()
        text.draw(at: CGPoint(x: (side - fitted.width) / 2, y: (side - fitted.height) / 2))
      }
    }
  }

  /// A disc of the bucket's colour with `draw` on top (nothing for a picture that would not decode).
  private static func disc(_ bucket: BucketIdentity, side: CGFloat, draw: ((CGSize) -> Void)?) -> Data? {
    let size = CGSize(width: side, height: side)
    let rgb = bucket.rgb
    return UIGraphicsImageRenderer(size: size).image { _ in
      UIColor(red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1).setFill()
      UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).fill()
      draw?(size)
    }.pngData()
  }

  private static func aspectFill(_ source: CGSize, in target: CGSize) -> CGRect {
    guard source.width > 0, source.height > 0 else { return CGRect(origin: .zero, size: target) }
    let scale = max(target.width / source.width, target.height / source.height)
    let fitted = CGSize(width: source.width * scale, height: source.height * scale)
    return CGRect(x: (target.width - fitted.width) / 2, y: (target.height - fitted.height) / 2, width: fitted.width, height: fitted.height)
  }
}
