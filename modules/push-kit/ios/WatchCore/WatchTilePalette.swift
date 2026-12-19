import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The colour a watch row's icon draws (planning#1350): the category mapping the notification tile uses, fed from what the
/// watch's tile carries. A tile has a kind and the hub's tone, not a raw state, so a lock-like device reads its security
/// from the tone: a warning or danger tone is an exposed device (unlocked, open), anything else is secured.
public enum WatchTilePalette {
  /// The colour a hub tone draws in: the palette token of the same name (the phone's `toneColor`). Muted is the
  /// foreground-muted ink.
  public static func color(of tone: WatchTileTone, in palette: Palette) -> PaletteColor {
    switch tone {
    case .success: return palette.success
    case .warning: return palette.warning
    case .danger: return palette.danger
    case .primary: return palette.primary
    case .info: return palette.info
    case .muted: return palette.foregroundMuted
    }
  }

  public static func category(of tile: WatchTile) -> ControlCategory { ControlCategory.of(tile.kind) }

  public static func role(of tile: WatchTile) -> PaletteRole {
    let category = category(of: tile)
    guard category == .lock else { return category.role(state: nil) }
    switch tile.tone {
    case .danger, .warning: return .danger
    case .success, .primary, .info, .muted: return .success
    }
  }
}
