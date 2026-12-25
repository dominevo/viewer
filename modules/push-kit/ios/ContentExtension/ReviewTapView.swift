import UIKit

/// One tappable text element of the review panel: an answer chip or the Send button. It wraps its text to the
/// width it is given (Dynamic Type never clips it) and is never under 44 pt tall.
final class ReviewTapView: UIControl {
  enum Style: Equatable {
    case chip(selected: Bool)
    case filled
  }

  static let minimumHeight: CGFloat = 44
  private static let inset: CGFloat = 12
  private static let verticalRoom: CGFloat = 20
  private static var font: UIFont { UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15, weight: .semibold)) }

  /// What a text of one line takes at the current text size.
  static var oneLineHeight: CGFloat { max(minimumHeight, ceil(font.lineHeight) + verticalRoom) }

  private let style: Style
  private let label = UILabel()

  init(text: String, style: Style, enabled: Bool = true) {
    self.style = style
    super.init(frame: .zero)
    label.font = Self.font
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.textAlignment = .center
    label.text = text
    label.isUserInteractionEnabled = false
    addSubview(label)
    isEnabled = enabled
    alpha = enabled ? 1 : 0.45
    layer.cornerRadius = GridCellStyle.cornerRadius
    layer.borderWidth = style == .filled ? 0 : GridCellStyle.borderWidth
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
    }
    backgroundColor = fill.resolvedColor(with: traitCollection)
    label.textColor = ink
    layer.borderColor = border.resolvedColor(with: traitCollection).cgColor
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws, and this callback would redraw twice.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let text = textSize(width: size.width)
    return CGSize(width: min(size.width, ceil(text.width) + 2 * Self.inset), height: max(Self.minimumHeight, ceil(text.height) + Self.verticalRoom))
  }

  private func textSize(width: CGFloat) -> CGSize {
    label.sizeThatFits(CGSize(width: max(1, width - 2 * Self.inset), height: .greatestFiniteMagnitude))
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let room = max(1, bounds.width - 2 * Self.inset)
    let text = textSize(width: bounds.width)
    label.frame = CGRect(
      x: max(Self.inset, (bounds.width - text.width) / 2), y: (bounds.height - text.height) / 2, width: min(room, ceil(text.width)),
      height: ceil(text.height))
  }
}
