import CoreGraphics
import Foundation
import ImageIO

/// A still decoded for the wrist: the pane picture and the strip thumbnail. The full-size image is never held; the hub
/// sends the original (it has no width hint yet), so the downsample happens on the way in and the bytes are dropped.
struct DecodedStill: @unchecked Sendable {
  let pane: CGImage
  let thumbnail: CGImage
}

enum LongLookImages {
  /// Longest side of the pane picture, in pixels: twice the widest watch screen, so the picture stays sharp on 49 mm
  /// (the hub's 480 tier decodes to this).
  static let paneMaxPixels = 420
  static let thumbnailMaxPixels = 90

  static func decode(_ data: Data) -> DecodedStill? {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return nil }
    return decode(source)
  }

  /// The frames of an animated GIF, planned by the shared `GifDecodePlan` and held to the watch's byte budget. An
  /// animation over the budget (or one that does not decode in full) gives its first frame; empty only when the data is
  /// not an image at all.
  static func decodeGif(_ data: Data) -> [CGImage] {
    guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return [] }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let width = properties?[kCGImagePropertyPixelWidth] as? Int ?? 0
    let height = properties?[kCGImagePropertyPixelHeight] as? Int ?? 0
    if width > 0, height > 0,
      let plan = WatchTilePolicy.gifFramePlan(frameCount: CGImageSourceGetCount(source), width: width, height: height)
    {
      let frames = plan.frameIndices.compactMap { index in
        thumbnail(source, index: index, maxPixels: plan.maxPixelSize)
      }
      if frames.count == plan.frameIndices.count { return frames }
    }
    return decode(source).map { [$0.pane] } ?? []
  }

  static func decode(fileURL: URL) -> DecodedStill? {
    let scoped = fileURL.startAccessingSecurityScopedResource()
    defer { if scoped { fileURL.stopAccessingSecurityScopedResource() } }
    guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, [kCGImageSourceShouldCache: false] as CFDictionary)
    else { return nil }
    return decode(source)
  }

  private static func decode(_ source: CGImageSource) -> DecodedStill? {
    guard let pane = thumbnail(source, maxPixels: paneMaxPixels),
      let small = thumbnail(source, maxPixels: thumbnailMaxPixels)
    else { return nil }
    return DecodedStill(pane: pane, thumbnail: small)
  }

  /// ImageIO decodes straight to the target size, so a large JPEG never exists as a full bitmap in memory.
  private static func thumbnail(_ source: CGImageSource, index: Int = 0, maxPixels: Int) -> CGImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixels,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, index, options as CFDictionary)
  }
}
