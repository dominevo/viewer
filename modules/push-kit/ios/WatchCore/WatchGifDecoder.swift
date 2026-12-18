import CoreGraphics
import Foundation
import ImageIO

/// The frames of a hub-resized GIF for the long look pane, held to the watch's byte budget.
public enum WatchGifDecoder {
  /// The planned frames; one frame (the first) when the animation is over the budget or its frames do not all decode;
  /// empty only when the data is not an image at all (the caller then keeps the poster).
  public static func decode(
    _ data: Data, budget: Int = WatchTilePolicy.gifWatchByteBudget
  ) -> [CGImage] {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return [] }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let width = properties?[kCGImagePropertyPixelWidth] as? Int ?? 0
    let height = properties?[kCGImagePropertyPixelHeight] as? Int ?? 0
    if let plan = WatchTilePolicy.gifFramePlan(
      frameCount: CGImageSourceGetCount(source), width: width, height: height, budget: budget)
    {
      let frames = plan.frameIndices.compactMap { frame(source, index: $0, maxPixels: plan.maxPixelSize) }
      if frames.count == plan.frameIndices.count { return frames }
    }
    return frame(source, index: 0, maxPixels: WatchTilePolicy.gifFrameMaxPixels).map { [$0] } ?? []
  }

  private static func frame(_ source: CGImageSource, index: Int, maxPixels: Int) -> CGImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixels,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, index, options as CFDictionary)
  }
}
