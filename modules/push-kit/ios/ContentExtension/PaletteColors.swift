import UIKit

/// The shared palette as UIKit colours. A colour resolves against the trait collection it is drawn in, so the extension
/// follows light and dark without re-reading anything.
enum PaletteColors {
  /// A dynamic colour: `pick` reads one token out of the palette of the current appearance.
  static func dynamic(_ pick: @escaping (Palette) -> PaletteColor, alpha: CGFloat = 1) -> UIColor {
    UIColor { traits in
      let color = pick(traits.userInterfaceStyle == .light ? Palette.light : Palette.dark)
      return UIColor(red: color.red, green: color.green, blue: color.blue, alpha: alpha)
    }
  }

  static func fixed(_ color: PaletteColor, alpha: CGFloat = 1) -> UIColor {
    UIColor(red: color.red, green: color.green, blue: color.blue, alpha: alpha)
  }

  static let background = dynamic { $0.background }
  static let surface = dynamic { $0.surface }
  static let border = dynamic { $0.border }
  static let foreground = dynamic { $0.foreground }
  static let foregroundMuted = dynamic { $0.foregroundMuted }
  static let primary = dynamic { $0.primary }
  /// The accent as ink: an accent text on a surface.
  static let accentInk = dynamic { $0.accentInk }
  static let onPicture = dynamic { $0.onPicture }

  /// The category's colour, optionally tinted over the surface (`overSurface`: opaque) or at an alpha.
  static func role(_ role: PaletteRole, over amount: Double? = nil, alpha: CGFloat = 1) -> UIColor {
    dynamic(
      { palette in
        let color = role.color(in: palette)
        return amount.map { color.mixed(over: palette.surface, amount: $0) } ?? color
      }, alpha: alpha)
  }
}
