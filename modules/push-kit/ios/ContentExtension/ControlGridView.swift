import UIKit

/// What one cell shows now.
struct RenderedChip: Equatable {
  let key: String
  let title: String
  /// The action line: the verb, or the confirm / unlock-to-use text.
  let actionLine: String?
  /// How the glyph disc is painted (planning#1382): decided in Core by the rule the watch row shares.
  let paint: GlyphPaint
  /// What the device is, for the tile's colour; and its raw state, which decides the colour of a lock-like device.
  let category: ControlCategory
  let rawState: String?
  let guarded: Bool
  let enabled: Bool
  /// Waiting for its second tap.
  let armed: Bool
  let busy: Bool
}

/// One cell, the same base device row as the watch (planning#1382): the two-state glyph disc on the left (the primary
/// action, the cell being the touch target), the whole name and the action line to its right, on a bordered surface tile.
/// Lit, the tile takes its category's colour (planning#1350); the palette is the shared one in `Core`.
private final class ControlCell: UIControl {
  private static let glyphSize: CGFloat = 36
  private static let leadingInset: CGFloat = 10
  private static let trailingInset: CGFloat = 8
  private static let textGap: CGFloat = 10
  private static let verticalInset: CGFloat = 8
  /// The category colour over the surface when lit, and at what alpha its border draws.
  private static let litFill = 0.22
  private static let litBorderAlpha: CGFloat = 0.55
  private static let armedFill = 0.14
  private let glyph = GlyphDiscView(side: ControlCell.glyphSize)
  private let nameLabel = UILabel()
  private let actionLabel = UILabel()

  override init(frame: CGRect) {
    super.init(frame: frame)
    layer.cornerRadius = 12
    layer.borderWidth = 1
    nameLabel.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13, weight: .semibold))
    nameLabel.adjustsFontForContentSizeCategory = true
    nameLabel.textColor = PaletteColors.foreground
    // The whole name, never cut: it wraps within the width left beside the glyph.
    nameLabel.numberOfLines = 0
    actionLabel.font = UIFontMetrics(forTextStyle: .caption2).scaledFont(for: .systemFont(ofSize: 11))
    actionLabel.adjustsFontForContentSizeCategory = true
    // "Tap again to confirm" and the unlock line are shown whole too; the grid grows its row for them.
    actionLabel.numberOfLines = 0

    let texts = UIStackView(arrangedSubviews: [nameLabel, actionLabel])
    texts.axis = .vertical
    texts.spacing = 1
    texts.isUserInteractionEnabled = false
    for item in [glyph, texts] as [UIView] {
      item.translatesAutoresizingMaskIntoConstraints = false
      addSubview(item)
    }
    NSLayoutConstraint.activate([
      glyph.leadingAnchor.constraint(equalTo: leadingAnchor, constant: ControlCell.leadingInset),
      glyph.centerYAnchor.constraint(equalTo: centerYAnchor),
      texts.topAnchor.constraint(greaterThanOrEqualTo: topAnchor, constant: ControlCell.verticalInset),
      texts.leadingAnchor.constraint(equalTo: glyph.trailingAnchor, constant: ControlCell.textGap),
      texts.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -ControlCell.trailingInset),
      texts.centerYAnchor.constraint(equalTo: centerYAnchor),
    ])
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  override var isHighlighted: Bool {
    didSet { alpha = isHighlighted ? 0.6 : 1 }
  }

  private var chip: RenderedChip?

  func apply(_ chip: RenderedChip) {
    self.chip = chip
    nameLabel.text = chip.title
    actionLabel.text = chip.actionLine
    actionLabel.isHidden = chip.actionLine == nil
    glyph.apply(chip.paint)
    isEnabled = chip.enabled && !chip.busy
    alpha = chip.enabled && !chip.busy ? 1 : 0.45
    refreshColors()

    // One element per cell: the name, then what it says and does; the padlock is spoken, not drawn-only.
    isAccessibilityElement = true
    accessibilityLabel = chip.title
    let spoken = chip.busy ? ControlChips.text(.refreshing) : chip.actionLine
    accessibilityValue = [spoken, chip.guarded ? ControlChips.text(.protected) : nil].compactMap { $0 }.joined(separator: ", ")
    accessibilityTraits = isEnabled ? .button : [.button, .notEnabled]
  }

  /// Colours that depend on the appearance: resolved again when light/dark changes and when the cell lands in a window.
  private func refreshColors() {
    guard let chip else { return }
    let role = chip.category.role(state: chip.rawState)
    let lit = chip.category.isLit(state: chip.rawState)
    let fill: UIColor
    let border: UIColor
    if chip.armed {
      fill = PaletteColors.role(.primary, over: ControlCell.armedFill)
      border = PaletteColors.primary
    } else if lit {
      fill = PaletteColors.role(role, over: ControlCell.litFill)
      border = PaletteColors.role(role, alpha: ControlCell.litBorderAlpha)
    } else {
      fill = PaletteColors.surface
      border = PaletteColors.border
    }
    actionLabel.textColor = chip.armed ? PaletteColors.primary : PaletteColors.foregroundMuted
    backgroundColor = fill.resolvedColor(with: traitCollection)
    layer.borderColor = border.resolvedColor(with: traitCollection).cgColor
  }

  /// The height this cell needs at `width`: the glyph's side or the name over the action line, whichever is taller, with
  /// a little air above and below. The grid takes the tallest cell of a row (never below its base row).
  func requiredHeight(width: CGFloat) -> CGFloat {
    let textWidth = max(0, width - ControlCell.leadingInset - ControlCell.glyphSize - ControlCell.textGap - ControlCell.trailingInset)
    let room = CGSize(width: textWidth, height: .greatestFiniteMagnitude)
    var text = nameLabel.sizeThatFits(room).height
    if !actionLabel.isHidden { text += 1 + actionLabel.sizeThatFits(room).height }
    return ceil(max(text, ControlCell.glyphSize) + 2 * ControlCell.verticalInset)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    refreshColors()
  }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    refreshColors()
  }

  override func tintColorDidChange() {
    super.tintColorDidChange()
    refreshColors()
  }
}

/// The wrapping grid of control cells under the tile strip: the camera's linked actions and devices. Frames are
/// computed from `ControlGrid` (the same arithmetic the extension sizes itself with), so no layout pass is
/// needed to know the height. When the token is gone the cells stay but grey, and an "Open in app" cell is the way on.
final class ControlGridView: UIView {
  var onTap: ((String) -> Void)?
  var onOpenApp: (() -> Void)?

  private var cells: [ControlCell] = []
  private let messageLabel = UILabel()
  private var messageHeight: CGFloat { messageLabel.isHidden ? 0 : 18 }

  override init(frame: CGRect) {
    super.init(frame: frame)
    messageLabel.font = .systemFont(ofSize: 12)
    messageLabel.textColor = .secondaryLabel
    messageLabel.numberOfLines = 1
    messageLabel.isHidden = true
    addSubview(messageLabel)
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  /// A short line under the cells (a refusal); nil clears it.
  func setMessage(_ text: String?) {
    messageLabel.text = text.map { "  " + $0 }
    messageLabel.isHidden = text == nil
    invalidateIntrinsicContentSize()
    setNeedsLayout()
  }

  /// `openAppTitle`: the "Open in app" cell is appended (the token is not usable).
  func render(_ chips: [RenderedChip], openAppTitle: String?) {
    cells.forEach { $0.removeFromSuperview() }
    var all = chips
    if let title = openAppTitle {
      all.append(
        RenderedChip(
          key: "open-app", title: title, actionLine: nil,
          paint: GlyphRule.paint(
            state: "", tone: .primary, hasPrimary: false, icon: ControlIcon.openAppKey, guarded: false, busy: false,
            actionable: true),
          category: .other, rawState: nil, guarded: false, enabled: true, armed: false, busy: false))
    }
    cells = all.map { chip in
      let cell = ControlCell()
      cell.apply(chip)
      let key = chip.key
      cell.addAction(
        UIAction { [weak self] _ in
          if key == "open-app" { self?.onOpenApp?() } else { self?.onTap?(key) }
        }, for: .touchUpInside)
      addSubview(cell)
      return cell
    }
    invalidateIntrinsicContentSize()
    setNeedsLayout()
  }

  /// 64 pt at the default text size, scaled with Dynamic Type up to the cap in `ControlGrid`.
  private var rowHeight: Double {
    ControlGrid.clampedRowHeight(
      scaled: Double(UIFontMetrics(forTextStyle: .footnote).scaledValue(for: CGFloat(ControlGrid.rowHeight), compatibleWith: traitCollection)))
  }

  /// One row of chips: the space held for the row while the linked devices are still being listed.
  func reservedHeight(width: CGFloat) -> Double {
    ControlGrid.height(count: 1, width: Double(width), rowHeight: rowHeight)
  }

  /// Each row is as tall as its tallest cell needs for its whole name and action line (never cut), and never below the
  /// 64 pt base row (scaled with Dynamic Type): with short names this is exactly the fixed grid, so nothing jumps.
  private func measuredRowHeights(width: CGFloat) -> [Double] {
    let columns = ControlGrid.columns(width: Double(width))
    let cellWidth = ControlGrid.cellWidth(width: Double(width), columns: columns)
    return ControlGrid.rowHeights(
      cellHeights: cells.map { Double($0.requiredHeight(width: CGFloat(cellWidth))) }, width: Double(width),
      minimum: rowHeight)
  }

  private func gridHeight(width: CGFloat) -> CGFloat {
    CGFloat(ControlGrid.height(rowHeights: measuredRowHeights(width: width)))
  }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if previous?.preferredContentSizeCategory != traitCollection.preferredContentSizeCategory {
      invalidateIntrinsicContentSize()
      setNeedsLayout()
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let width = Double(bounds.width)
    let columns = ControlGrid.columns(width: width)
    let cellWidth = CGFloat(ControlGrid.cellWidth(width: width, columns: columns))
    let heights = measuredRowHeights(width: bounds.width)
    var rowTop = CGFloat(ControlGrid.verticalPadding)
    var rowTops: [CGFloat] = []
    for height in heights {
      rowTops.append(rowTop)
      rowTop += CGFloat(height + ControlGrid.rowGap)
    }
    for (index, cell) in cells.enumerated() {
      let row = index / columns, column = index % columns
      cell.frame = CGRect(
        x: CGFloat(ControlGrid.horizontalPadding) + CGFloat(column) * (cellWidth + CGFloat(ControlGrid.columnGap)),
        y: rowTops[row], width: cellWidth, height: CGFloat(heights[row]))
    }
    let top = gridHeight(width: bounds.width)
    messageLabel.frame = CGRect(x: CGFloat(ControlGrid.horizontalPadding) - 4, y: top, width: bounds.width, height: messageHeight)
  }

  /// Height for the proposed width: the stack and the extension's own sizing both ask here.
  override func systemLayoutSizeFitting(
    _ targetSize: CGSize, withHorizontalFittingPriority horizontal: UILayoutPriority,
    verticalFittingPriority vertical: UILayoutPriority
  ) -> CGSize {
    CGSize(width: targetSize.width, height: gridHeight(width: targetSize.width) + messageHeight)
  }

  override var intrinsicContentSize: CGSize {
    let width = bounds.width > 0 ? bounds.width : UIScreen.main.bounds.width
    return CGSize(width: UIView.noIntrinsicMetric, height: gridHeight(width: width) + messageHeight)
  }
}
