import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// How a device row's glyph is painted (planning#1382). The rule itself (on / off / unknown / offline / sensor / busy /
/// guarded) is ONE implementation in `Core` (`GlyphRule`), shared with the phone's notification content extension; this
/// file only reads a watch tile into it.
public typealias WatchGlyphPaint = GlyphPaint

public enum WatchGlyph {
  public static let offlineIcon = GlyphRule.offlineIcon
  public static let offlineState = GlyphRule.offlineState
  public static let unknownState = GlyphRule.unknownState

  /// `awaiting`: the run settled but the hub is still moving the device (the list is being read again until it changes).
  public static func paint(of tile: WatchTile, phase: WatchRowPhase, awaiting: Bool = false) -> WatchGlyphPaint {
    GlyphRule.paint(
      state: tile.state, tone: tile.tone, hasPrimary: tile.primary != nil, icon: tile.icon, guarded: tile.guarded,
      animation: tile.animation, busy: phase == .running || awaiting, actionable: tile.runnable || tile.opensPhone)
  }

  /// The colour roles of a paint, as palette colours: `(background, ink, ring)`; nil where the paint draws none.
  public static func colors(of paint: WatchGlyphPaint, in palette: Palette)
    -> (background: PaletteColor?, ink: PaletteColor, ring: PaletteColor?)
  {
    GlyphRule.colors(of: paint, in: palette)
  }

  public static func fillPair(of tone: WatchTileTone, in palette: Palette) -> (fill: PaletteColor, on: PaletteColor) {
    tone.fillPair(in: palette)
  }
}

/// The re-read after a run the hub answered "still moving" (planning#1382): the list asks again, 2 s, 4 s, 8 s after the
/// run, until the tile's state changed or the attempts are used up. One shot at 2 s left a slow device stale.
public enum WatchPendingReread {
  /// Seconds to wait before each successive re-read.
  public static let delays: [TimeInterval] = [2, 4, 8]

  /// The wait before re-read number `attempt` (0-based); nil when the attempts are used up.
  public static func delay(afterAttempts attempt: Int) -> TimeInterval? {
    delays.indices.contains(attempt) ? delays[attempt] : nil
  }

  /// The tile's state moved from what the run handed back: the re-read has what it was waiting for. A tile that is no
  /// longer there changes nothing worth waiting for.
  public static func settled(baseline: WatchTile?, current: WatchTile?) -> Bool {
    guard let baseline, let current else { return true }
    return baseline.state != current.state || baseline.stateText != current.stateText || baseline.value != current.value
      || baseline.tone != current.tone || baseline.animation != current.animation
  }
}
