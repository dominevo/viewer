import UIKit

/// One tappable text element of the review panel: an answer chip, a button of the count or the Send button. It wraps its text to the
/// width it is given (Dynamic Type never clips it) and is never under 44 pt tall.
final class ReviewTapView: UIControl {
  enum Style: Equatable {
    case chip(selected: Bool)
    case filled
    /// The quiet fill, a step above the panel in both appearances: a choice nobody made yet, or a Send that is not what the panel asks first.
    case neutral
    /// "Wrong", once it is tapped.
    case danger
    /// An edge and nothing in it: a number that is shown and cannot be picked.
    case outlined
  }

  /// The least width that holds its longest word whole, at the text size it is drawn with.
  var leastWidth: CGFloat { widestWord + iconRoom + 2 * side }
  var widestWord: CGFloat {
    (label.text ?? "").split(whereSeparator: \.isWhitespace)
      .map { ceil((String($0) as NSString).size(withAttributes: [.font: label.font ?? Self.font]).width) }.max() ?? 0
  }

  static let minimumHeight: CGFloat = 44
  private static let inset: CGFloat = 12
  private static let verticalRoom: CGFloat = 20
  private static var font: UIFont { UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15, weight: .semibold)) }

  /// What a text of one line takes at the current text size.
  static var oneLineHeight: CGFloat { max(minimumHeight, ceil(font.lineHeight) + verticalRoom) }

  private let style: Style
  private let label = UILabel()
  private let icon = UIImageView()
  private static let iconSide: CGFloat = 18
  private static let iconGap: CGFloat = 8
  /// A narrow cell of a grid (a number) keeps the grid's own air instead of a button's.
  var isNarrow = false { didSet { setNeedsLayout() } }
  private var side: CGFloat { isNarrow ? CGFloat(ReviewPanelLayout.tileInset) : Self.inset }
  /// What the icon takes beside the text.
  private var iconRoom: CGFloat { icon.image == nil ? 0 : Self.iconSide + Self.iconGap }

  init(text: String, icon key: String? = nil, style: Style, enabled: Bool = true) {
    self.style = style
    super.init(frame: .zero)
    label.font = Self.font
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.textAlignment = .center
    label.text = text
    label.isUserInteractionEnabled = false
    addSubview(label)
    icon.image = key.flatMap { CatalogIconImage.image(for: $0, side: Self.iconSide) }
    addSubview(icon)
    isEnabled = enabled
    alpha = enabled ? 1 : 0.45
    layer.cornerRadius = GridCellStyle.cornerRadius
    layer.borderWidth = style.hasBorder ? GridCellStyle.borderWidth : 0
    isAccessibilityElement = true
    accessibilityLabel = text
    accessibilityTraits = enabled ? .button : [.button, .notEnabled]
    refreshColors()
    // iOS 17 observes the appearance through the trait registry; below it the override at the end of this class does.
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: ReviewTapView, _) in view.refreshColors() }
    }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override var isHighlighted: Bool {
    didSet { alpha = isEnabled ? (isHighlighted ? 0.6 : 1) : 0.45 }
  }

  private func refreshColors() {
    let fill: UIColor
    let ink: UIColor
    var border = PaletteColors.border
    switch style {
    case .chip(let selected):
      fill = selected ? PaletteColors.dynamic { $0.primaryFill } : PaletteColors.surface
      ink = selected ? PaletteColors.dynamic { $0.primaryOn } : PaletteColors.foreground
      if selected { border = PaletteColors.dynamic { $0.primaryFill } }
    case .filled:
      fill = PaletteColors.dynamic { $0.primaryFill }
      ink = PaletteColors.dynamic { $0.primaryOn }
    case .neutral:
      fill = PaletteColors.dynamic { $0.surfaceHover }
      ink = PaletteColors.foreground
    case .danger:
      fill = PaletteColors.dynamic { $0.dangerFill }
      ink = PaletteColors.dynamic { $0.dangerOn }
    case .outlined:
      fill = .clear
      ink = PaletteColors.foregroundMuted
    }
    backgroundColor = fill.resolvedColor(with: traitCollection)
    label.textColor = ink
    icon.tintColor = ink
    layer.borderColor = border.resolvedColor(with: traitCollection).cgColor
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws, and this callback would redraw twice.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let text = textSize(width: size.width)
    return CGSize(width: min(size.width, ceil(text.width) + iconRoom + 2 * Self.inset), height: max(Self.minimumHeight, ceil(text.height) + Self.verticalRoom))
  }

  private func textSize(width: CGFloat) -> CGSize {
    label.sizeThatFits(CGSize(width: max(1, width - 2 * side - iconRoom), height: .greatestFiniteMagnitude))
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let room = max(1, bounds.width - 2 * side - iconRoom)
    let text = textSize(width: bounds.width)
    let left = max(side, (bounds.width - text.width - iconRoom) / 2)
    icon.frame = CGRect(x: left, y: (bounds.height - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
    label.frame = CGRect(
      x: left + iconRoom, y: (bounds.height - text.height) / 2, width: min(room, ceil(text.width)),
      height: ceil(text.height))
  }
}

extension ReviewTapView.Style {
  fileprivate var hasBorder: Bool {
    switch self {
    case .chip, .outlined: return true
    case .filled, .neutral, .danger: return false
    }
  }
}
