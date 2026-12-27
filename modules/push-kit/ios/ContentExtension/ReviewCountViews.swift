import UIKit

/// The answer about a count that stands at the hub, in the place of its question (planning#1650): the hub's own words.
final class ReviewCountCard: UIView {
  static var questionFont: UIFont { UIFontMetrics(forTextStyle: .headline).scaledFont(for: .systemFont(ofSize: 17, weight: .bold)) }
  private static var titleFont: UIFont { UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: .systemFont(ofSize: 15, weight: .semibold)) }
  private static var noteFont: UIFont { UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13)) }
  private static let iconSide: CGFloat = 20
  private static let iconGap: CGFloat = 12
  private static let inset: CGFloat = 12

  private let icon = UIImageView(image: CatalogIconImage.image(for: "check", side: iconSide))
  private let title = UILabel()
  private let note = UILabel()

  init(_ standing: ReviewCountStanding) {
    super.init(frame: .zero)
    layer.cornerRadius = GridCellStyle.cornerRadius
    layer.borderWidth = GridCellStyle.borderWidth
    title.font = Self.titleFont
    title.text = standing.title
    title.textColor = PaletteColors.foreground
    note.font = Self.noteFont
    note.text = standing.note
    note.textColor = PaletteColors.foregroundMuted
    note.isHidden = standing.note == nil
    // The green check is the answer just given, or given before. One that stood against it gets a neutral one.
    icon.tintColor = standing.isOwn ? PaletteColors.role(.success) : PaletteColors.foregroundMuted
    for label in [title, note] {
      label.adjustsFontForContentSizeCategory = true
      label.numberOfLines = 0
    }
    [icon, title, note].forEach(addSubview)
    isAccessibilityElement = true
    accessibilityLabel = standing.title
    accessibilityValue = standing.note
    accessibilityTraits = .staticText
    refreshColors()
    // iOS 17 observes the appearance through the trait registry; below it the override at the end of this class does.
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: ReviewCountCard, _) in view.refreshColors() }
    }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  private func refreshColors() {
    backgroundColor = PaletteColors.surface.resolvedColor(with: traitCollection)
    layer.borderColor = PaletteColors.border.resolvedColor(with: traitCollection).cgColor
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }

  private var left: CGFloat { Self.inset + Self.iconSide + Self.iconGap }

  private func heights(width: CGFloat) -> (title: CGFloat, note: CGFloat) {
    let room = CGSize(width: max(1, width - left - Self.inset), height: .greatestFiniteMagnitude)
    return (ceil(title.sizeThatFits(room).height), note.isHidden ? 0 : ceil(note.sizeThatFits(room).height) + GridCellStyle.lineSpacing)
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    let heights = heights(width: size.width)
    return CGSize(width: size.width, height: heights.title + heights.note + 2 * Self.inset)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let heights = heights(width: bounds.width)
    let width = max(1, bounds.width - left - Self.inset)
    // Beside the first line of the title.
    icon.frame = CGRect(
      x: Self.inset, y: Self.inset + (title.font.lineHeight - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
    title.frame = CGRect(x: left, y: Self.inset, width: width, height: heights.title)
    note.frame = CGRect(
      x: left, y: title.frame.maxY + GridCellStyle.lineSpacing, width: width, height: max(0, heights.note - GridCellStyle.lineSpacing))
  }
}

/// Why the count was not saved: a line in the danger colour behind its icon.
final class ReviewCountNote: UIView {
  private static let iconSide: CGFloat = 15
  private static let iconGap: CGFloat = 8
  private let icon = UIImageView(image: CatalogIconImage.image(for: "triangle-alert", side: iconSide))
  private let label = UILabel()

  init(_ text: String) {
    super.init(frame: .zero)
    label.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = text
    label.textColor = PaletteColors.role(.danger)
    icon.tintColor = PaletteColors.role(.danger)
    addSubview(icon)
    addSubview(label)
    isAccessibilityElement = true
    accessibilityLabel = text
    accessibilityTraits = .staticText
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  private func textHeight(width: CGFloat) -> CGFloat {
    ceil(label.sizeThatFits(CGSize(width: max(1, width - Self.iconSide - Self.iconGap), height: .greatestFiniteMagnitude)).height)
  }

  override func sizeThatFits(_ size: CGSize) -> CGSize {
    CGSize(width: size.width, height: max(Self.iconSide, textHeight(width: size.width)))
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let left = Self.iconSide + Self.iconGap
    icon.frame = CGRect(x: 0, y: (label.font.lineHeight - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
    label.frame = CGRect(x: left, y: 0, width: max(1, bounds.width - left), height: textHeight(width: bounds.width))
  }
}
