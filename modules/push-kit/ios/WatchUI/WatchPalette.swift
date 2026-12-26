import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(WatchCore)
  @testable import WatchCore
#endif

/// The shared palette (`Core`) as SwiftUI colours. The watch is always dark, so it reads the dark palette.
enum WatchPalette {
  static let palette = Palette.dark

  static func color(_ color: PaletteColor, opacity: Double = 1) -> Color {
    Color(red: color.red, green: color.green, blue: color.blue).opacity(opacity)
  }

  static func role(_ role: PaletteRole, opacity: Double = 1) -> Color { color(role.color(in: palette), opacity: opacity) }

  /// The colour of a hub tone: its palette token (`WatchTilePalette.color`).
  static func tone(_ tone: WatchTileTone) -> Color { color(WatchTilePalette.color(of: tone, in: palette)) }

  /// The icon colour of a tile's row.
  static func icon(for tile: WatchTile) -> Color { role(WatchTilePalette.role(of: tile)) }

  static let surface = color(palette.surface)
  /// The dark disc behind a control drawn over the live picture.
  static let scrim = color(palette.background, opacity: 0.55)
  static let primary = color(palette.primary)
  static let muted = color(palette.foregroundMuted)
  static let danger = color(palette.danger)
  static let warning = color(palette.warning)
  static let success = color(palette.success)
  static let foreground = color(palette.foreground)
  /// The page behind a picture, and the ink drawn over a picture.
  static let background = color(palette.background)
  static let onPicture = color(palette.onPicture)
  /// A full-width button: the accent fill, and the neutral one.
  static let primaryFill = color(palette.primaryFill)
  static let primaryOn = color(palette.primaryOn)
  static let neutralFill = color(palette.neutralFill)
  static let neutralOn = color(palette.neutralOn)
}
