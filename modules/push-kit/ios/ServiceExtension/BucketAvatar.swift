import UIKit

/// The bucket drawn as a round avatar: its own downloaded image when the app has that file, else its glyph in white
/// on a disc of its colour. A bucket with neither has no avatar, and the notification keeps the app icon.
enum BucketAvatar {
  static func pngData(for bucket: BucketIdentity, store: BucketImageStore? = nil, side: CGFloat = 120) -> Data? {
    let size = CGSize(width: side, height: side)
    if let hash = bucket.assetHash, let file = store?.url(for: hash), let picture = UIImage(contentsOfFile: file.path) {
      return UIGraphicsImageRenderer(size: size).image { _ in
        UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).addClip()
        picture.draw(in: aspectFill(picture.size, in: size))
      }.pngData()
    }
    guard let glyph = bucket.glyph else { return nil }
    let configuration = UIImage.SymbolConfiguration(pointSize: side * 0.46, weight: .semibold)
    guard
      let symbol = UIImage(systemName: glyph.symbolName, withConfiguration: configuration)?
        .withTintColor(.white, renderingMode: .alwaysOriginal)
    else { return nil }
    let rgb = bucket.rgb
    let image = UIGraphicsImageRenderer(size: size).image { _ in
      UIColor(red: rgb.red, green: rgb.green, blue: rgb.blue, alpha: 1).setFill()
      UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).fill()
      let fitted = symbol.size
      symbol.draw(
        in: CGRect(
          x: (side - fitted.width) / 2, y: (side - fitted.height) / 2, width: fitted.width, height: fitted.height))
    }
    return image.pngData()
  }

  private static func aspectFill(_ source: CGSize, in target: CGSize) -> CGRect {
    guard source.width > 0, source.height > 0 else { return CGRect(origin: .zero, size: target) }
    let scale = max(target.width / source.width, target.height / source.height)
    let fitted = CGSize(width: source.width * scale, height: source.height * scale)
    return CGRect(x: (target.width - fitted.width) / 2, y: (target.height - fitted.height) / 2, width: fitted.width, height: fitted.height)
  }
}
