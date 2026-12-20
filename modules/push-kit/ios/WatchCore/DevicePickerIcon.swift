import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The icon a picker row shows (planning#1419): the hub's catalogue key drawn from the GENERATED catalogue path, as a PNG
/// the system tints (a template image). No symbol name and no colour is chosen here.
public enum DevicePickerIcon {
  /// Pixels per side; the catalogue's 24-unit box is scaled to it.
  public static let side = 96

  /// The PNG for a key, or nil: silently for no key (a list cached before icons were read), logged for a key the catalogue does not have.
  public static func png(key: String?, log: PushKitLog?) -> Data? {
    guard let key else { return nil }
    guard let path = CatalogIcons.paths[key] else {
      log?.warning("device picker icon unknown", ["key": key])
      return nil
    }
    guard let segments = try? SVGPath.parse(path) else {
      log?.warning("device picker icon unreadable", ["key": key])
      return nil
    }
    let scale = CGFloat(side) / 24
    guard
      let context = CGContext(
        data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    else { return nil }
    // The catalogue's y axis runs down; CoreGraphics' runs up.
    context.translateBy(x: 0, y: CGFloat(side))
    context.scaleBy(x: scale, y: -scale)
    context.setStrokeColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    context.setLineWidth(2)
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.addPath(SVGPath.cgPath(segments))
    context.strokePath()
    guard let image = context.makeImage(), let data = CFDataCreateMutable(nil, 0),
      let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { return nil }
    return data as Data
  }
}
