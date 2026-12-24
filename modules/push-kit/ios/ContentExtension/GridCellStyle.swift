import UIKit

/// How a cell of the panel under the strip looks: the device controls and the objects of a review are drawn with it, so
/// the two panels read as one grid.
enum GridCellStyle {
  static let cornerRadius: CGFloat = 12
  static let borderWidth: CGFloat = 1
  static let leadingInset: CGFloat = 10
  static let trailingInset: CGFloat = 8
  static let verticalInset: CGFloat = 8
  /// Between the lines of a cell.
  static let lineSpacing: CGFloat = 1
  /// The neutral block that holds a panel's place until it is there.
  static let placeholderFill = UIColor.secondarySystemFill

  static var nameFont: UIFont { UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13, weight: .semibold)) }
  static var lineFont: UIFont { UIFontMetrics(forTextStyle: .caption2).scaledFont(for: .systemFont(ofSize: 11)) }

  /// 64 pt at the default text size, scaled with Dynamic Type up to the cap in `ControlGrid`.
  static func rowHeight(compatibleWith traits: UITraitCollection) -> Double {
    ControlGrid.clampedRowHeight(
      scaled: Double(UIFontMetrics(forTextStyle: .footnote).scaledValue(for: CGFloat(ControlGrid.rowHeight), compatibleWith: traits)))
  }
}

extension CGRect {
  init(_ rect: ReviewRect) { self.init(x: rect.x, y: rect.y, width: rect.width, height: rect.height) }
}
