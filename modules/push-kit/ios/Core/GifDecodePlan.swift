import Foundation

/// How much of an animated GIF the content extension decodes. Every decoded frame is a full bitmap
/// (width x height x 4 bytes) held until the notification closes, and the extension shares a small
/// memory ceiling with the video player and the web view, so the plan caps three things at once:
/// frames (`maxFrames`), the longest side (`maxSide`) and the total decoded bytes (`byteBudget`).
/// Worst case with the constants below: 30 frames x 457 x 457 x 4 bytes, about 24 MB.
public struct GifDecodePlan: Equatable {
  public static let maxFrames = 30
  public static let maxSide = 480
  public static let byteBudget = 24 * 1024 * 1024

  /// Source frame indexes to decode, evenly spread over the whole clip (the first is always 0).
  public let frameIndices: [Int]
  /// The longest side every decoded frame is scaled to.
  public let maxPixelSize: Int

  public init(sourceFrameCount: Int, width: Int, height: Int) {
    let count = max(sourceFrameCount, 0)
    let kept = min(count, GifDecodePlan.maxFrames)
    if kept == 0 {
      frameIndices = []
    } else {
      // floor(i * count / kept) is strictly increasing for kept <= count, starts at 0 and stays below count.
      frameIndices = (0..<kept).map { $0 * count / kept }
    }
    let longest = max(width, height, 1)
    var side = min(longest, GifDecodePlan.maxSide)
    let frames = max(kept, 1)
    let area = Double(max(width, 1)) * Double(max(height, 1))
    let scaledArea = area * pow(Double(side) / Double(longest), 2)
    let bytes = Double(frames) * scaledArea * 4
    if bytes > Double(GifDecodePlan.byteBudget) {
      side = max(Int(Double(side) * (Double(GifDecodePlan.byteBudget) / bytes).squareRoot()), 1)
    }
    maxPixelSize = side
  }

  /// Decoded bytes of the whole plan for a source of this size (an upper bound).
  public func decodedBytes(width: Int, height: Int) -> Int {
    let longest = max(width, height, 1)
    let scale = min(Double(maxPixelSize) / Double(longest), 1)
    return Int((Double(max(width, 1)) * scale).rounded(.up) * (Double(max(height, 1)) * scale).rounded(.up) * 4)
      * frameIndices.count
  }
}
