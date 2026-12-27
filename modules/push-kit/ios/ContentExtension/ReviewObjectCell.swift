import UIKit

/// One object of the review, drawn as a cell of the device grid (`GridCellStyle`): what it was taken for and how surely,
/// and under it the answer chosen for it or how sending it ended. One with labels wears its label's icon. The selected one,
/// and one corrected under a count, has the primary border.
final class ReviewObjectCell: UIControl {
  private static let iconSide: CGFloat = 22
  private static let iconGap: CGFloat = 10
  private static let stackedGap: CGFloat = 4
  private static let smallestScale: CGFloat = 0.6

  private let cell: ReviewCell
  /// The icon over the text instead of beside it (`needsStacking`), the same for every cell of a panel.
  var isStacked = false { didSet { setNeedsLayout() } }
  private let icon = UIImageView()
  private let titleLabel = UILabel()
  private let detailLabel = UILabel()

  init(_ cell: ReviewCell) {
    self.cell = cell
    super.init(frame: .zero)
    layer.cornerRadius = GridCellStyle.cornerRadius
    layer.borderWidth = GridCellStyle.borderWidth
    titleLabel.font = GridCellStyle.nameFont
    titleLabel.text = cell.title
    detailLabel.font = GridCellStyle.lineFont
    detailLabel.text = cell.detail?.text
    detailLabel.isHidden = cell.detail == nil
    icon.image = cell.icon.flatMap { CatalogIconImage.image(for: $0, side: Self.iconSide) }
    icon.isHidden = cell.icon == nil
    addSubview(icon)
    for label in [titleLabel, detailLabel] {
      label.adjustsFontForContentSizeCategory = true
      label.numberOfLines = 0
      label.isUserInteractionEnabled = false
      addSubview(label)
    }
    isAccessibilityElement = true
    accessibilityValue = cell.detail?.text
    accessibilityTraits = cell.isSelected ? [.button, .selected] : .button
    refreshColors()
    // iOS 17 observes the appearance through the trait registry; below it the override at the end of this class does.
    if #available(iOS 17.0, *) {
      registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: ReviewObjectCell, _) in view.refreshColors() }
    }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override var isHighlighted: Bool {
    didSet { alpha = isHighlighted ? 0.6 : 1 }
  }

  private func refreshColors() {
    titleLabel.textColor = PaletteColors.foreground
    icon.tintColor = PaletteColors.foreground
    switch cell.detail?.tone {
    case .refused?: detailLabel.textColor = PaletteColors.role(.danger)
    case .chosen?: detailLabel.textColor = PaletteColors.foreground
    case .corrected?: detailLabel.textColor = PaletteColors.accentInk
    case .settled?, nil: detailLabel.textColor = PaletteColors.foregroundMuted
    }
    backgroundColor = PaletteColors.surface.resolvedColor(with: traitCollection)
    let border = cell.isMarked ? PaletteColors.primary : PaletteColors.border
    layer.borderColor = border.resolvedColor(with: traitCollection).cgColor
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }

  /// The two lines whole at `width`, with the grid cell's air around them.
  func requiredHeight(width: CGFloat) -> CGFloat {
    let text = textHeights(width: width).total
    let content = icon.isHidden ? text : isStacked ? Self.iconSide + Self.stackedGap + text : max(text, Self.iconSide)
    return ceil(content + 2 * GridCellStyle.verticalInset)
  }

  /// With large text a word can be wider than the room the icon leaves beside it, and would be cut in two.
  func needsStacking(width: CGFloat) -> Bool {
    guard !icon.isHidden else { return false }
    let room = width - GridCellStyle.leadingInset - Self.iconSide - Self.iconGap - GridCellStyle.trailingInset
    return max(
      Self.widestWord(of: titleLabel.text, font: GridCellStyle.nameFont), Self.widestWord(of: detailLabel.text, font: GridCellStyle.lineFont)) > room
  }

  /// Where the text starts: after an icon beside it.
  private var textLeft: CGFloat { GridCellStyle.leadingInset + (icon.isHidden || isStacked ? 0 : Self.iconSide + Self.iconGap) }

  /// With the largest text a single word can be wider than the whole cell, and would be cut in two: that line is drawn
  /// smaller, as much as the word needs.
  private func fit(_ label: UILabel, _ base: UIFont, to room: CGFloat) {
    let widest = Self.widestWord(of: label.text, font: base)
    let wanted = widest > room ? base.withSize(max(base.pointSize * Self.smallestScale, floor(base.pointSize * room / widest))) : base
    if label.font != wanted { label.font = wanted }
  }

  private static func widestWord(of text: String?, font: UIFont) -> CGFloat {
    (text ?? "").split(whereSeparator: \.isWhitespace).map { ceil((String($0) as NSString).size(withAttributes: [.font: font]).width) }.max() ?? 0
  }

  private func textHeights(width: CGFloat) -> (title: CGFloat, detail: CGFloat, total: CGFloat) {
    let room = CGSize(width: max(1, width - textLeft - GridCellStyle.trailingInset), height: .greatestFiniteMagnitude)
    fit(titleLabel, GridCellStyle.nameFont, to: room.width)
    fit(detailLabel, GridCellStyle.lineFont, to: room.width)
    let title = ceil(titleLabel.sizeThatFits(room).height)
    guard !detailLabel.isHidden else { return (title, 0, title) }
    let detail = ceil(detailLabel.sizeThatFits(room).height)
    return (title, detail, title + GridCellStyle.lineSpacing + detail)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let heights = textHeights(width: bounds.width)
    let width = max(0, bounds.width - textLeft - GridCellStyle.trailingInset)
    let over = isStacked && !icon.isHidden ? Self.iconSide + Self.stackedGap : 0
    let top = (bounds.height - heights.total - over) / 2 + over
    icon.frame = CGRect(
      x: GridCellStyle.leadingInset, y: over > 0 ? top - over : (bounds.height - Self.iconSide) / 2, width: Self.iconSide, height: Self.iconSide)
    titleLabel.frame = CGRect(x: textLeft, y: top, width: width, height: heights.title)
    detailLabel.frame = CGRect(
      x: textLeft, y: top + heights.title + GridCellStyle.lineSpacing, width: width, height: heights.detail)
  }
}
