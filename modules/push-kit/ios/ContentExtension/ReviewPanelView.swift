import UIKit

/// The review panel, in the place of the device controls while the review picture is selected: the objects as cells of the
/// same grid, the labels (or the answers, from an older hub) of the selected one, the status line and Send. It draws a
/// `ReviewState` and reports taps; it decides nothing. Laid out by hand from `ReviewPanelLayout`, so its height at a width is known before it is on screen.
final class ReviewPanelView: UIView {
  var onSelectBox: ((String) -> Void)?
  var onChoose: ((String) -> Void)?
  var onMore: (() -> Void)?
  var onLess: (() -> Void)?
  var onBoxOff: ((Bool) -> Void)?
  var onSend: (() -> Void)?

  private enum Block {
    case cells([ReviewObjectCell])
    case chips([ReviewTapView])
    case heading(UILabel)
    case tiles([ReviewLabelTileView], words: [String])
    case line(UIView)

    var views: [UIView] {
      switch self {
      case .cells(let views): return views
      case .chips(let views): return views
      case .heading(let view): return [view]
      case .tiles(let views, _): return views
      case .line(let view): return [view]
      }
    }
  }

  private var blocks: [Block] = []
  /// The elements in reading order (object, answer, Send), each under a name that survives a redraw.
  private var elements: [(key: String, view: UIView)] = []
  /// Holds the panel's place while the set is read.
  private let placeholder = UIView()
  private let boxOffRow = ReviewBoxOffRow()

  override init(frame: CGRect) {
    super.init(frame: frame)
    placeholder.backgroundColor = GridCellStyle.placeholderFill
    placeholder.layer.cornerRadius = GridCellStyle.cornerRadius
    addSubview(placeholder)
    boxOffRow.onChange = { [weak self] in self?.onBoxOff?($0) }
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  /// nil while the set is on its way: the placeholder alone.
  func render(_ state: ReviewState?) {
    // Every part is made again, which would throw VoiceOver back to the top of the notification.
    let focused = elements.first { $0.view.accessibilityElementIsFocused() }?.key
    let before = blocks.flatMap(\.views)
    elements = []
    blocks = state.map(makeBlocks) ?? []
    // The switch row stays in place while it is wanted; taking it out would cut its movement.
    let kept = blocks.flatMap(\.views).contains(boxOffRow)
    before.filter { !(kept && $0 === boxOffRow) }.forEach { $0.removeFromSuperview() }
    blocks.flatMap(\.views).forEach(addSubview)
    placeholder.isHidden = state != nil
    accessibilityElements = elements.map(\.view)
    setNeedsLayout()
    if let focused, let view = elements.first(where: { $0.key == focused })?.view {
      UIAccessibility.post(notification: .layoutChanged, argument: view)
    }
  }

  func height(forWidth width: CGFloat) -> CGFloat {
    guard width > 0 else { return 0 }
    guard !blocks.isEmpty else {
      return CGFloat(reservedHeight)
    }
    return CGFloat(placed(width: width).height)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let width = Double(bounds.width)
    placeholder.frame = CGRect(ReviewPanelLayout.reservedFrame(width: width, height: reservedHeight))
    for (block, frames) in zip(blocks, placed(width: bounds.width).frames) {
      for (view, frame) in zip(block.views, frames) { view.frame = CGRect(frame) }
    }
  }

  private var rowHeight: Double { GridCellStyle.rowHeight(compatibleWith: traitCollection) }
  private var reservedHeight: Double {
    ReviewPanelLayout.reservedHeight(
      rowHeight: rowHeight, tapHeight: Double(ReviewTapView.oneLineHeight), headingHeight: Double(ceil(Self.headingFont.lineHeight)),
      tileHeight: Double(ReviewLabelTileView.usualHeight))
  }
  private static var headingFont: UIFont { UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13, weight: .semibold)) }

  // MARK: blocks

  private func makeBlocks(_ state: ReviewState) -> [Block] {
    var blocks: [Block] = [.cells(state.cells().map { cell in objectCell(cell, state: state) })]
    if let grid = state.labelGrid() {
      blocks += labelBlocks(grid, enabled: !state.sending && state.ended == nil)
    } else if let box = state.selectedBox, !state.isAnswered(box.id) {
      let chips = answerChips(of: box, state: state)
      if !chips.isEmpty { blocks.append(.chips(chips)) }
    }
    if let end = state.ended { blocks.append(.line(note(ReviewText.ended(end)))) }
    if state.notSent { blocks.append(.line(note(ReviewText.text(.notSent)))) }
    if let action = state.sendAction { blocks.append(.line(sendButton(action, enabled: state.canSend))) }
    return blocks
  }

  private func objectCell(_ cell: ReviewCell, state: ReviewState) -> ReviewObjectCell {
    let view = ReviewObjectCell(cell)
    let box = state.review.box(id: cell.id)
    // With labels the lines of the cell say it all; without, the title alone is read out as a sentence.
    view.accessibilityLabel = cell.icon != nil ? cell.title : box.map { ReviewText.accessibilityLabel(of: $0, answered: nil) } ?? cell.title
    view.addAction(UIAction { [weak self] _ in self?.onSelectBox?(cell.id) }, for: .touchUpInside)
    elements.append(("box:\(cell.id)", view))
    return view
  }

  private func labelBlocks(_ grid: ReviewLabelGrid, enabled: Bool) -> [Block] {
    let heading = UILabel()
    heading.font = Self.headingFont
    heading.adjustsFontForContentSizeCategory = true
    heading.numberOfLines = 0
    heading.text = grid.heading
    heading.textColor = PaletteColors.foregroundMuted
    heading.accessibilityTraits = .header
    elements.append(("heading", heading))
    let tiles = grid.tiles.map { tile -> ReviewLabelTileView in
      let view = ReviewLabelTileView(tile, enabled: enabled)
      switch tile.entry {
      case .label(let label):
        view.addAction(UIAction { [weak self] _ in self?.onChoose?(label.id) }, for: .touchUpInside)
        elements.append(("answer:\(label.id)", view))
      case .otherAnimals:
        view.addAction(UIAction { [weak self] _ in self?.onMore?() }, for: .touchUpInside)
        elements.append(("more", view))
      }
      return view
    }
    var blocks: [Block] = [.heading(heading), .tiles(tiles, words: grid.tiles.map(\.text))]
    if grid.showsOtherAnimals {
      let back = ReviewBackView(enabled: enabled)
      back.addAction(UIAction { [weak self] _ in self?.onLess?() }, for: .touchUpInside)
      elements.append(("less", back))
      blocks.append(.line(back))
    }
    if let off = grid.boxOff {
      boxOffRow.show(isOn: off, enabled: enabled)
      elements.append(("boxOff", boxOffRow.element))
      blocks.append(.line(boxOffRow))
    }
    return blocks
  }

  private func answerChips(of box: ReviewBox, state: ReviewState) -> [ReviewTapView] {
    let enabled = !state.sending && state.ended == nil
    let revealed = state.moreShown.contains(box.id)
    var chips = box.answers.filter { !$0.more || revealed }.map { answer -> ReviewTapView in
      let selected = state.choices[box.id] == answer.id
      let chip = ReviewTapView(text: answer.text, style: .chip(selected: selected), enabled: enabled)
      if selected { chip.accessibilityTraits.insert(.selected) }
      chip.addAction(UIAction { [weak self] _ in self?.onChoose?(answer.id) }, for: .touchUpInside)
      elements.append(("answer:\(answer.id)", chip))
      return chip
    }
    if box.answers.contains(where: \.more), !revealed {
      let more = ReviewTapView(text: ReviewText.text(.more), style: .chip(selected: false), enabled: enabled)
      more.addAction(UIAction { [weak self] _ in self?.onMore?() }, for: .touchUpInside)
      elements.append(("more", more))
      chips.append(more)
    }
    return chips
  }

  private func sendButton(_ action: ReviewSendAction, enabled: Bool) -> UIView {
    let title: String
    switch action {
    case .send(let count): title = ReviewText.sendTitle(count: count)
    case .confirm(let corrections, let confirmed): title = ReviewText.confirmTitle(corrections: corrections, confirmed: confirmed)
    case .sending: title = ReviewText.text(.sending)
    case .retry: title = ReviewText.text(.retry)
    }
    let button = ReviewTapView(text: title, style: .filled, enabled: enabled)
    button.addAction(UIAction { [weak self] _ in self?.onSend?() }, for: .touchUpInside)
    elements.append(("send", button))
    return button
  }

  /// Why the answers are not saved.
  private func note(_ text: String) -> UIView {
    let label = UILabel()
    label.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = text
    label.textColor = PaletteColors.role(.danger)
    elements.append(("note:\(text)", label))
    return label
  }

  // MARK: layout

  private func placed(width: CGFloat) -> (frames: [[ReviewRect]], height: Double) {
    let inner = CGFloat(ReviewPanelLayout.innerWidth(Double(width)))
    func size(_ view: UIView) -> ReviewPanelLayout.Size {
      let fitted = view.sizeThatFits(CGSize(width: inner, height: .greatestFiniteMagnitude))
      return ReviewPanelLayout.Size(width: Double(ceil(fitted.width)), height: Double(ceil(fitted.height)))
    }
    let measured: [ReviewPanelLayout.Block] = blocks.map { block in
      switch block {
      case .cells(let cells):
        let cellWidth = CGFloat(ReviewPanelLayout.cellWidth(count: cells.count, width: Double(width)))
        let stacked = cells.contains { $0.needsStacking(width: cellWidth) }
        cells.forEach { $0.isStacked = stacked }
        return .cells(heights: cells.map { Double($0.requiredHeight(width: cellWidth)) }, minimum: rowHeight)
      case .chips(let chips): return .chips(chips.map(size))
      case .heading(let label): return .heading(height: size(label).height)
      case .tiles(let tiles, let words):
        let columns = ReviewPanelLayout.tileColumns(widestWord: Double(ReviewLabelTileView.widestWord(in: words)), width: Double(width))
        let tileWidth = CGFloat(ReviewPanelLayout.tileWidth(columns: columns, width: Double(width)))
        return .tiles(
          heights: tiles.map { Double($0.requiredHeight(width: tileWidth)) }, minimum: Double(ReviewTapView.minimumHeight), columns: columns)
      case .line(let view): return .line(height: size(view).height)
      }
    }
    return ReviewPanelLayout.place(measured, width: Double(width))
  }
}
