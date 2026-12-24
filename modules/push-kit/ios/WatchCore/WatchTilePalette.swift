import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The colour a watch row's icon draws (planning#1350): the category mapping the notification tile uses, fed from what the
/// watch's tile carries. A climate device reads its mode from the tile's state; a lock-like device reads its security from
/// the hub's tone: a warning or danger tone is an exposed device (unlocked, open), anything else is secured, except a tile
/// whose state is unknown or offline, which is neither (the neutral info role).
public enum WatchTilePalette {
  /// The colour a hub tone draws in: the palette token of the same name (the phone's `toneColor`). Muted is the
  /// foreground-muted ink.
  public static func color(of tone: WatchTileTone, in palette: Palette) -> PaletteColor { tone.color(in: palette) }

  public static func category(of tile: WatchTile) -> ControlCategory { ControlCategory.of(tile.kind) }

  public static func role(of tile: WatchTile) -> PaletteRole {
    let category = category(of: tile)
    guard category == .lock else { return category.role(state: tile.state) }
    if tile.state == GlyphRule.unknownState || tile.state == GlyphRule.offlineState { return .info }
    switch tile.tone {
    case .danger, .warning: return .danger
    case .success, .primary, .info, .heat, .muted: return .success
    }
  }
}
