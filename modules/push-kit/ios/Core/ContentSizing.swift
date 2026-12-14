import Foundation

/// The height of the expanded notification, computed rather than left to a layout pass. iOS opens the
/// container at the Info.plist initial ratio and only grows it when the extension sets `preferredContentSize`;
/// a size that waits for `viewDidLayoutSubviews` stays at that ratio whenever the layout never runs.
public enum ContentSizing {
  /// The tallest the media pane gets (a clip, a picture, a live page).
  public static let maxMediaHeight: Double = 360
  public static let minPictureHeight: Double = 120
  public static let fallbackPictureHeight: Double = 200
  public static let audioHeight: Double = 96
  /// Space between the stacked parts, and under the last one.
  public static let spacing: Double = 8
  public static let bottomPadding: Double = 8

  /// Height of the media pane for the given width. `imageSize` is the displayed picture, when there is one.
  public static func mediaHeight(kind: AttachmentPolicy.MediaKind?, width: Double, imageSize: (width: Double, height: Double)?)
    -> Double
  {
    switch kind {
    case .image?, .gif?:
      guard let size = imageSize, size.width > 0 else { return fallbackPictureHeight }
      return min(max(width * size.height / size.width, minPictureHeight), maxMediaHeight)
    case .video?, .live?: return min(width * 9 / 16, maxMediaHeight)
    case .audio?: return audioHeight
    case nil: return 0
    }
  }

  /// Total height of the stacked parts. A hidden part passes `nil` and takes no space and no gap.
  public static func totalHeight(parts: [Double?]) -> Double {
    let shown = parts.compactMap { $0 }.filter { $0 > 0 }
    guard !shown.isEmpty else { return 0 }
    return shown.reduce(0, +) + spacing * Double(shown.count - 1) + bottomPadding
  }
}
