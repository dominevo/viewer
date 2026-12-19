import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// How a device row's glyph is painted (planning#1382): the phone's `resolveGlyphPaint` rule over what the watch's tile
/// carries. Pure; the view only draws what is decided here.
///
/// - on / active (a tone that is not muted): `solid`, the tone's fill with its own ink on it;
/// - off (muted tone): `outline`, a ring in the muted ink;
/// - `unknown`: `dashed`, never a status colour, no action;
/// - `offline`: outline with the wifi-off icon, no action;
/// - a tile with no primary (a sensor): `outline` in its own tone, no action;
/// - a run in flight, or a pending one the hub has not confirmed: a spinner over the ring;
/// - the hub's animation (a cover moving): the icon pulses or turns;
/// - a guarded device: the lock badge.
public struct WatchGlyphPaint: Equatable {
  public enum Fill: Equatable {
    case solid, outline, dashed
  }

  public enum Badge: Equatable {
    case lock
  }

  public let fill: Fill
  /// The tone of the fill or the ring; a dashed glyph is always muted.
  public let tone: WatchTileTone
  /// A catalog key.
  public let icon: String
  /// A spinner over the glyph: the tap has not been confirmed by the hub yet.
  public let spinner: Bool
  public let motion: WatchTileAnimation
  public let badge: Badge?
  /// A tap on the glyph does something (runs, asks, or hands to the phone).
  public let tappable: Bool
}

public enum WatchGlyph {
  /// The icon an offline device draws.
  public static let offlineIcon = "wifi-off"
  public static let offlineState = "offline"
  public static let unknownState = "unknown"

  /// `awaiting`: the run settled but the hub is still moving the device (the list is being read again until it changes).
  public static func paint(of tile: WatchTile, phase: WatchRowPhase, awaiting: Bool = false) -> WatchGlyphPaint {
    let busy = phase == .running || awaiting
    let actionable = !busy && (tile.runnable || tile.opensPhone)
    let motion = busy ? .none : tile.animation
    if tile.state == offlineState {
      let icon = CatalogIcons.contains(offlineIcon) ? offlineIcon : tile.icon
      return WatchGlyphPaint(
        fill: .outline, tone: .muted, icon: icon, spinner: busy, motion: .none, badge: nil, tappable: false)
    }
    if tile.state == unknownState {
      return WatchGlyphPaint(
        fill: .dashed, tone: .muted, icon: tile.icon, spinner: busy, motion: .none, badge: nil, tappable: false)
    }
    let fill: WatchGlyphPaint.Fill = tile.primary == nil || tile.tone == .muted ? .outline : .solid
    // An off device wears its catalog `-off` sibling when the build-time pairing has one (planning#1382); the hub
    // sends one icon key, never a per-state one.
    let icon = tile.tone == .muted ? CatalogIcons.offVariants[tile.icon] ?? tile.icon : tile.icon
    return WatchGlyphPaint(
      fill: fill, tone: tile.tone, icon: icon, spinner: busy, motion: motion, badge: tile.guarded ? .lock : nil,
      tappable: actionable)
  }

  /// The colour roles of a paint, as palette colours: `(background, ink, ring)`; nil where the paint draws none.
  public static func colors(of paint: WatchGlyphPaint, in palette: Palette)
    -> (background: PaletteColor?, ink: PaletteColor, ring: PaletteColor?)
  {
    switch paint.fill {
    case .solid:
      let pair = fillPair(of: paint.tone, in: palette)
      return (pair.fill, pair.on, nil)
    case .outline:
      let ink = WatchTilePalette.color(of: paint.tone, in: palette)
      return (nil, ink, paint.tone == .muted ? palette.foregroundSubtle : ink)
    case .dashed:
      return (nil, palette.foregroundSubtle, palette.foregroundSubtle)
    }
  }

  /// The opaque fill of a tone and the ink put on it; a muted tone has no fill pair of its own (it is outlined).
  public static func fillPair(of tone: WatchTileTone, in palette: Palette) -> (fill: PaletteColor, on: PaletteColor) {
    switch tone {
    case .success: return (palette.successFill, palette.successOn)
    case .warning: return (palette.warningFill, palette.warningOn)
    case .danger: return (palette.dangerFill, palette.dangerOn)
    case .primary: return (palette.primaryFill, palette.primaryOn)
    case .info: return (palette.infoFill, palette.infoOn)
    case .muted: return (palette.surface, palette.foregroundMuted)
    }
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
