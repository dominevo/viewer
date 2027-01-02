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

  /// How long an unresolved reservation holds its space; a hub that never answers leaves no hole after it.
  public static let reservationTimeout: Double = 8

  /// Where one part of the notification stands. A part that is still on its way holds a reserved height from the
  /// first frame, so the container opens near its final size instead of growing as each part appears.
  public enum PartState: Equatable {
    /// Not part of this notification.
    case hidden
    /// On its way: `reserved` is the space held for it, `observed` what it measures now (0 when not drawn yet).
    case loading(reserved: Double, observed: Double)
    /// Resolved: its real height.
    case loaded(Double)
    /// Resolved without anything to show: the reservation is dropped.
    case failed
  }

  /// Placeholder height of a media pane that has no picture yet: 16:9 of the width, bounded like a clip.
  public static func reservedMediaHeight(width: Double) -> Double { min(width * 9 / 16, maxMediaHeight) }

  /// How much of the screen's height an expanded notification is taken to show without scrolling: the rest is the system's
  /// margins and its own buttons.
  public static let viewedShare: Double = 0.75

  /// A picture above buttons that must be reached: it gives up height, down to `minPictureHeight`, so that it and the `others`
  /// (every other part, gaps included) fit `room`. One already lower than that keeps its height.
  public static func pictureHeight(_ wanted: Double, others: Double, room: Double) -> Double {
    min(wanted, max(minPictureHeight, room - others))
  }

  /// What one part contributes after `waited` seconds. A loading part never shrinks below its reservation (nor
  /// below what it already measures) and holds it until the timeout, then falls back to what it measures.
  public static func height(of part: PartState, waited: Double) -> Double? {
    switch part {
    case .hidden, .failed: return nil
    case .loaded(let height): return height
    case .loading(let reserved, let observed):
      if waited >= reservationTimeout { return observed > 0 ? observed : nil }
      return max(reserved, observed)
    }
  }

  /// Total height of the parts by state, the reservations of the unresolved ones included.
  public static func totalHeight(states: [PartState], waited: Double) -> Double {
    totalHeight(parts: states.map { height(of: $0, waited: waited) })
  }

  /// Total height of the parts by state when `joins` pairs of them share a card (the header and the question).
  /// `flushEnd`: the last part's own card ends the notification, edge to edge.
  public static func totalHeight(states: [PartState], waited: Double, joins: Int, flushEnd: Bool = false) -> Double {
    totalHeight(parts: states.map { height(of: $0, waited: waited) }, joins: joins, flushEnd: flushEnd)
  }

  /// Total height of the stacked parts. A hidden part passes `nil` and takes no space and no gap. `joins` is how many
  /// neighbours stand on one card, with no gap between them (never more than the gaps there are). With `flushEnd` the
  /// room under the last part is left out: under a card as wide as the notification it shows as a strip of another colour.
  public static func totalHeight(parts: [Double?], joins: Int = 0, flushEnd: Bool = false) -> Double {
    let shown = parts.compactMap { $0 }.filter { $0 > 0 }
    guard !shown.isEmpty else { return 0 }
    let gaps = max(0, shown.count - 1 - max(0, joins))
    return shown.reduce(0, +) + spacing * Double(gaps) + (flushEnd ? 0 : bottomPadding)
  }

  /// The header and the question are one card (planning#1818) when the question is there and no part stands between
  /// them: a picture, a strip or an area between the two keeps them apart, each as it was.
  public static func joinsHeader(ask: Double, between: [Double?]) -> Bool {
    ask > 0 && between.allSatisfy { ($0 ?? 0) <= 0 }
  }
}
