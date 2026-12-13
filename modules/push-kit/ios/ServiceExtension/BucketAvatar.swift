import UIKit

/// The bucket drawn as a round avatar: its glyph in white on a disc of its colour. A bucket with no glyph has no
/// avatar, and the notification keeps the app icon.
enum BucketAvatar {
  static func pngData(for bucket: BucketIdentity, side: CGFloat = 120) -> Data? {
    guard let glyph = bucket.glyph else { return nil }
    let configuration = UIImage.SymbolConfiguration(pointSize: side * 0.46, weight: .semibold)
    guard
      let symbol = UIImage(systemName: glyph.symbolName, withConfiguration: configuration)?
        .withTintColor(.white, renderingMode: .alwaysOriginal)
    else { return nil }
    let rgb = bucket.rgb
    let size = CGSize(width: side, height: side)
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
}
