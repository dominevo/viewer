import CoreGraphics
import Foundation
import ImageIO

/// The review frame decoded for a screen, bounded: the picture's declared size is read from its header and judged before
/// a pixel is decoded, and the picture never exists larger than `maxSide`.
public enum ReviewPicture {
  public static func decode(_ data: Data, maxSide: Int) -> Swift.Result<CGImage, ReviewClient.LoadFailure> {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let header = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = (header[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
      let height = (header[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue
    else { return .failure(.unavailable("bad-image")) }
    guard ReviewClient.frameFits(pixelWidth: width, pixelHeight: height) else { return .failure(.unavailable("image-too-large")) }
    guard
      let image = CGImageSourceCreateThumbnailAtIndex(
        source, 0,
        [
          kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceCreateThumbnailWithTransform: true,
          kCGImageSourceThumbnailMaxPixelSize: maxSide,
        ] as CFDictionary)
    else { return .failure(.unavailable("bad-image")) }
    return .success(image)
  }
}
