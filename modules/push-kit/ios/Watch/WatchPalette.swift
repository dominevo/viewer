import SwiftUI

/// The shared palette (`Core`) as SwiftUI colours. The watch is always dark, so it reads the dark palette.
enum WatchPalette {
  static let palette = Palette.dark

  static func color(_ color: PaletteColor, opacity: Double = 1) -> Color {
    Color(red: color.red, green: color.green, blue: color.blue).opacity(opacity)
  }

  static func role(_ role: PaletteRole, opacity: Double = 1) -> Color { color(role.color(in: palette), opacity: opacity) }

  /// The icon colour of a tile's row.
  static func icon(for tile: WatchTile) -> Color { role(WatchTilePalette.role(of: tile)) }

  static let surface = color(palette.surface)
  /// The dark disc behind a control drawn over the live picture.
  static let scrim = color(palette.background, opacity: 0.55)
  static let primary = color(palette.primary)
  static let danger = color(palette.danger)
}
