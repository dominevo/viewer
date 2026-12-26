import UIKit

/// One label of the review panel: the icon over its word, or the word alone. The chosen one is filled, as a chosen answer is.
final class ReviewLabelTileView: UIControl {
  private static let iconSide: CGFloat = 20
  private static let gap: CGFloat = 5
  private static let verticalInset: CGFloat = 10
  private static let inset = CGFloat(ReviewPanelLayout.tileInset)
  private static func font(selected: Bool) -> UIFont {
    UIFontMetrics(forTextStyle: .caption1).scaledFont(for: .systemFont(ofSize: 12, weight: selected ? .bold : .medium))
  }

  /// A tile with an icon and one line, for the place held while the set is read.
  static var usualHeight: CGFloat { ceil(2 * verticalInset + iconSide + gap + font(selected: false).lineHeight) }

  private let selectedTile: Bool
  private let icon = UIImageView()
  private let label = UILabel()

  init(_ tile: ReviewLabelTile, enabled: Bool) {
    selectedTile = tile.isSelected
    super.init(frame: .zero)
    icon.image = tile.icon.flatMap { CatalogIconImage.image(for: $0, side: Self.iconSide) }
    icon.isHidden = tile.icon == nil
    label.font = Self.font(selected: tile.isSelected)
    label.adjustsFontForContentSizeCategory = true
    label.textAlignment = .center
    // The chosen word is bold on the lines it had before: a little smaller where it no longer fits, so the grid stays still.
    label.adjustsFontSizeToFitWidth = true
    label.minimumScaleFactor = 0.8
    label.text = tile.text
    addSubview(icon)
    addSubview(label)
    layer.cornerRadius = GridCellStyle.cornerRadius
    layer.borderWidth = GridCellStyle.borderWidth
    isEnabled = enabled
    alpha = enabled ? 1 : 0.45
    isAccessibilityElement = true
    accessibilityLabel = tile.text
    accessibilityTraits = enabled ? .button : [.button, .notEnabled]
    if tile.isSelected { accessibilityTraits.insert(.selected) }
    refreshColors()
    // iOS 17 observes the appearance through the trait registry; below it the override at the end of this class does.
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: ReviewLabelTileView, _) in view.refreshColors() }
    }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override var isHighlighted: Bool {
    didSet { alpha = isEnabled ? (isHighlighted ? 0.6 : 1) : 0.45 }
  }

  /// The widest single word at the width a chosen tile needs, so choosing one never moves the grid.
  static func widestWord(in texts: [String]) -> CGFloat {
    let words = texts.flatMap { $0.split(separator: " ") }
    return words.map { ceil((String($0) as NSString).size(withAttributes: [.font: font(selected: true)]).width) }.max() ?? 0
  }

  func requiredHeight(width: CGFloat) -> CGFloat {
    2 * Self.verticalInset + textHeight(width: width) + (icon.isHidden ? 0 : Self.iconSide + Self.gap)
  }

  /// The word as a tile that is not chosen draws it.
  private func textHeight(width: CGFloat) -> CGFloat {
    let room = CGSize(width: max(1, width - 2 * Self.inset), height: .greatestFiniteMagnitude)
    return ceil(((label.text ?? "") as NSString).boundingRect(
      with: room, options: .usesLineFragmentOrigin, attributes: [.font: Self.font(selected: false)], context: nil).height)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let text = textHeight(width: bounds.width)
    label.numberOfLines = max(1, Int((text / Self.font(selected: false).lineHeight).rounded()))
    let head = icon.isHidden ? 0 : Self.iconSide + Self.gap
    let top = (bounds.height - head - text) / 2
    icon.frame = CGRect(x: (bounds.width - Self.iconSide) / 2, y: top, width: Self.iconSide, height: Self.iconSide)
    label.frame = CGRect(x: Self.inset, y: top + head, width: max(0, bounds.width - 2 * Self.inset), height: text)
  }

  private func refreshColors() {
    let fill = selectedTile ? PaletteColors.dynamic { $0.primaryFill } : PaletteColors.surface
    let ink = selectedTile ? PaletteColors.dynamic { $0.primaryOn } : PaletteColors.foreground
    backgroundColor = fill.resolvedColor(with: traitCollection)
    layer.borderColor = (selectedTile ? fill : PaletteColors.border).resolvedColor(with: traitCollection).cgColor
    label.textColor = ink
    icon.tintColor = ink
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }
}

/// "The box is imprecise" with its switch. One view for the life of the panel, so the switch finishes its own movement.
final class ReviewBoxOffRow: UIControl {
  private static let iconSide: CGFloat = 20
  private static let inset: CGFloat = 12
  private static let gap: CGFloat = 10

  var onChange: ((Bool) -> Void)?

  private let icon = UIImageView(image: CatalogIconImage.image(for: ReviewLabelIcon.boxOff, side: 20))
  private let label = UILabel()
  private let toggle = UISwitch()
  /// What VoiceOver reaches: the switch, which says the words of the row.
  var element: UIView { toggle }

  init() {
    super.init(frame: .zero)
    label.font = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = ReviewText.text(.boxOff)
    toggle.accessibilityLabel = label.text
    toggle.onTintColor = PaletteColors.dynamic { $0.primaryFill }
    // The row takes the knob's touches too: a switch held for a moment changes even when its touch is then cancelled by a scroll.
    toggle.isUserInteractionEnabled = false
    for view in [icon, label, toggle] { addSubview(view) }
    layer.cornerRadius = GridCellStyle.cornerRadius
    layer.borderWidth = GridCellStyle.borderWidth
    label.textColor = PaletteColors.foreground
    icon.tintColor = PaletteColors.foreground
    // VoiceOver may change the switch itself.
    toggle.addAction(UIAction { [weak self] _ in self.map { $0.onChange?($0.toggle.isOn) } }, for: .valueChanged)
    // The whole row is the switch, not only its knob.
    addAction(
      UIAction { [weak self] _ in
        guard let self else { return }
        self.toggle.setOn(!self.toggle.isOn, animated: true)
        self.onChange?(self.toggle.isOn)
      }, for: .touchUpInside)
    refreshColors()
    // iOS 17 observes the appearance through the trait registry; below it the override at the end of this class does.
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: ReviewBoxOffRow, _) in view.refreshColors() }
    }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  func show(isOn: Bool, enabled: Bool) {
    if toggle.isOn != isOn { toggle.setOn(isOn, animated: false) }
    isEnabled = enabled
    toggle.isEnabled = enabled
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    CGSize(width: size.width, height: max(ReviewTapView.minimumHeight, ceil(textHeight(width: size.width)) + 2 * GridCellStyle.verticalInset))
  }

  private func textWidth(_ width: CGFloat) -> CGFloat {
    max(1, width - 2 * Self.inset - Self.iconSide - 2 * Self.gap - toggle.intrinsicContentSize.width)
  }

  private func textHeight(width: CGFloat) -> CGFloat {
    label.sizeThatFits(CGSize(width: textWidth(width), height: .greatestFiniteMagnitude)).height
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let knob = toggle.intrinsicContentSize
    icon.frame = CGRect(x: Self.inset, y: (bounds.height - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
    label.frame = CGRect(x: icon.frame.maxX + Self.gap, y: 0, width: textWidth(bounds.width), height: bounds.height)
    toggle.frame = CGRect(x: bounds.width - Self.inset - knob.width, y: (bounds.height - knob.height) / 2, width: knob.width, height: knob.height)
  }

  private func refreshColors() {
    backgroundColor = PaletteColors.surface.resolvedColor(with: traitCollection)
    layer.borderColor = PaletteColors.border.resolvedColor(with: traitCollection).cgColor
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }
}

/// "All labels", with an arrow back: the way out of "Another animal".
final class ReviewBackView: UIControl {
  private static let iconSide: CGFloat = 16
  private static let gap: CGFloat = 4

  private let icon = UIImageView(image: CatalogIconImage.image(for: ReviewLabelIcon.back, side: 16))
  private let label = UILabel()

  init(enabled: Bool) {
    super.init(frame: .zero)
    label.font = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15, weight: .semibold))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = ReviewText.text(.allLabels)
    label.textColor = PaletteColors.accentInk
    icon.tintColor = PaletteColors.accentInk
    addSubview(icon)
    addSubview(label)
    isEnabled = enabled
    alpha = enabled ? 1 : 0.45
    isAccessibilityElement = true
    accessibilityLabel = label.text
    accessibilityTraits = enabled ? .button : [.button, .notEnabled]
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override var isHighlighted: Bool {
    didSet { alpha = isEnabled ? (isHighlighted ? 0.6 : 1) : 0.45 }
  }

  private func text(width: CGFloat) -> CGSize {
    label.sizeThatFits(CGSize(width: max(1, width - Self.iconSide - Self.gap), height: .greatestFiniteMagnitude))
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    CGSize(width: size.width, height: max(ReviewTapView.minimumHeight, ceil(text(width: size.width).height)))
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let size = text(width: bounds.width)
    icon.frame = CGRect(x: 0, y: (bounds.height - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
    label.frame = CGRect(x: icon.frame.maxX + Self.gap, y: (bounds.height - size.height) / 2, width: ceil(size.width), height: size.height)
  }
}
