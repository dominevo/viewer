import UIKit

/// One object of the review, drawn as a cell of the device grid (`GridCellStyle`): what it was taken for and how surely,
/// and under it the answer chosen for it or how sending it ended. The selected one has the primary border.
final class ReviewObjectCell: UIControl {
  private let cell: ReviewCell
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
    switch cell.detail?.tone {
    case .refused?: detailLabel.textColor = PaletteColors.role(.danger)
    case .chosen?: detailLabel.textColor = PaletteColors.foreground
    case .settled?, nil: detailLabel.textColor = PaletteColors.foregroundMuted
    }
    backgroundColor = PaletteColors.surface.resolvedColor(with: traitCollection)
    let border = cell.isSelected ? PaletteColors.primary : PaletteColors.border
    layer.borderColor = border.resolvedColor(with: traitCollection).cgColor
  }

  /// Below iOS 17 only: from 17 the registration in `init` already redraws.
  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if #unavailable(iOS 17.0) { refreshColors() }
  }

  /// The two lines whole at `width`, with the grid cell's air around them.
  func requiredHeight(width: CGFloat) -> CGFloat { ceil(textHeights(width: width).total + 2 * GridCellStyle.verticalInset) }

  private func textHeights(width: CGFloat) -> (title: CGFloat, detail: CGFloat, total: CGFloat) {
    let room = CGSize(width: max(1, width - GridCellStyle.leadingInset - GridCellStyle.trailingInset), height: .greatestFiniteMagnitude)
    let title = ceil(titleLabel.sizeThatFits(room).height)
    guard !detailLabel.isHidden else { return (title, 0, title) }
    let detail = ceil(detailLabel.sizeThatFits(room).height)
    return (title, detail, title + GridCellStyle.lineSpacing + detail)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let heights = textHeights(width: bounds.width)
    let width = max(0, bounds.width - GridCellStyle.leadingInset - GridCellStyle.trailingInset)
    let top = (bounds.height - heights.total) / 2
    titleLabel.frame = CGRect(x: GridCellStyle.leadingInset, y: top, width: width, height: heights.title)
    detailLabel.frame = CGRect(
      x: GridCellStyle.leadingInset, y: top + heights.title + GridCellStyle.lineSpacing, width: width, height: heights.detail)
  }
}
