import UIKit

/// One tappable text element of the review bar: a chip, the Send button, the closed line or an object card. It wraps its
/// text to the width it is given (Dynamic Type never clips it) and is never under 44 pt tall.
final class ReviewTapView: UIControl {
  enum Style: Equatable {
    case chip(selected: Bool)
    case filled
    case plain
    case card(selected: Bool)
  }

  private static let minimumHeight: CGFloat = 44
  private static let inset: CGFloat = 12
  private static let iconSide: CGFloat = 18
  private static let iconGap: CGFloat = 8

  private let style: Style
  private let label = UILabel()
  private let icon = UIImageView()

  init(text: String, style: Style, icon image: UIImage? = nil, enabled: Bool = true) {
    self.style = style
    super.init(frame: .zero)
    label.font = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15, weight: .semibold))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = text
    label.isUserInteractionEnabled = false
    icon.image = image
    icon.contentMode = .scaleAspectFit
    icon.isHidden = image == nil
    icon.isUserInteractionEnabled = false
    addSubview(label)
    addSubview(icon)
    isEnabled = enabled
    alpha = enabled ? 1 : 0.45
    layer.cornerRadius = style == .plain ? 0 : 12
    layer.borderWidth = style == .plain || style == .filled ? 0 : 1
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
    case .plain:
      fill = .clear
      ink = PaletteColors.foreground
    case .card(let selected):
      fill = PaletteColors.surface
      ink = PaletteColors.foreground
      if selected { border = PaletteColors.primary }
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

  private var horizontalInset: CGFloat { style == .plain ? 0 : Self.inset }
  private var iconRoom: CGFloat { icon.isHidden ? 0 : Self.iconSide + Self.iconGap }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let room = max(1, size.width - 2 * horizontalInset - iconRoom)
    let text = label.sizeThatFits(CGSize(width: room, height: .greatestFiniteMagnitude))
    let width = min(size.width, ceil(text.width) + 2 * horizontalInset + iconRoom)
    return CGSize(width: width, height: max(Self.minimumHeight, ceil(text.height) + 20))
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let room = max(1, bounds.width - 2 * horizontalInset - iconRoom)
    let text = label.sizeThatFits(CGSize(width: room, height: .greatestFiniteMagnitude))
    let centred = style == .filled || style == .chip(selected: true) || style == .chip(selected: false)
    let textX = centred ? max(horizontalInset, (bounds.width - text.width - iconRoom) / 2) : horizontalInset
    label.frame = CGRect(x: textX, y: (bounds.height - text.height) / 2, width: min(room, ceil(text.width)), height: ceil(text.height))
    icon.frame = CGRect(
      x: bounds.width - horizontalInset - Self.iconSide, y: (bounds.height - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
  }
}
