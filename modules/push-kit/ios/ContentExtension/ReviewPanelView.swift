import UIKit

/// The review panel, in the place of the device controls while the review picture is selected: the objects as cells of the
/// same grid, the labels (or the answers, from an older hub) of the selected one, the status line and Send. It draws a
/// `ReviewState` and reports taps, with the question about the count over the objects when there is one (planning#1650); it decides nothing. Laid out by hand from `ReviewPanelLayout`, so its height at a width is known before it is on screen.
final class ReviewPanelView: UIView {
  var onSelectBox: ((String) -> Void)?
  var onChoose: ((String) -> Void)?
  var onMore: (() -> Void)?
  var onLess: (() -> Void)?
  var onBoxOff: ((Bool) -> Void)?
  var onSend: (() -> Void)?
  var onRight: (() -> Void)?
  var onWrong: (() -> Void)?
  var onNumber: ((String) -> Void)?

  private enum Block {
    case cells([ReviewObjectCell])
    case chips([ReviewTapView])
    case heading(UILabel)
    case tiles([ReviewLabelTileView], words: [String])
    /// Two buttons side by side, on the columns of the cells.
    case pair([ReviewTapView])
    case numbers([ReviewTapView])
    case line(UIView)

    var views: [UIView] {
      switch self {
      case .cells(let views): return views
      case .chips(let views): return views
      case .heading(let view): return [view]
      case .tiles(let views, _): return views
      case .pair(let views): return views
      case .numbers(let views): return views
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
    var blocks = countBlocks(state)
    if state.showsObjects {
      if state.review.count != nil { blocks.append(.heading(heading(ReviewText.count(.objects), key: "objects"))) }
      blocks.append(.cells(state.cells().map { cell in objectCell(cell, state: state) }))
      if let grid = state.labelGrid() {
        blocks += labelBlocks(grid, enabled: !state.sending && state.ended == nil)
      } else if let box = state.selectedBox, !state.isAnswered(box.id) {
        let chips = answerChips(of: box, state: state)
        if !chips.isEmpty { blocks.append(.chips(chips)) }
      }
    }
    if let end = state.ended { blocks.append(.line(note(ReviewText.ended(end)))) }
    if state.notSent { blocks.append(.line(note(ReviewText.text(.notSent)))) }
    if let action = state.sendAction { blocks.append(.line(sendButton(action, enabled: state.canSend, quiet: state.sendIsQuiet))) }
    return blocks
  }

  /// The question and its two buttons, the numbers once it is wrong, or the answer that stands in their place.
  private func countBlocks(_ state: ReviewState) -> [Block] {
    if let standing = state.countStanding() {
      let card = ReviewCountCard(standing)
      elements.append(("countCard", card))
      return [.line(card)]
    }
    let trouble = state.countNote().map { text -> Block in
      let view = ReviewCountNote(text)
      elements.append(("countNote", view))
      return .line(view)
    }
    guard state.asksCount, let count = state.review.count else { return [trouble].compactMap { $0 } }
    let enabled = !state.sending && state.ended == nil
    let right = tap(ReviewText.count(.right), icon: "check", style: state.saysRight ? .filled : .neutral, selected: state.saysRight, enabled: enabled, key: "right") {
      [weak self] in self?.onRight?()
    }
    let wrong = tap(ReviewText.count(.wrong), icon: "x", style: state.asksNumber ? .danger : .neutral, selected: state.asksNumber, enabled: enabled, key: "wrong") {
      [weak self] in self?.onWrong?()
    }
    var blocks: [Block] = [.heading(heading(count.question, key: "question", font: ReviewCountCard.questionFont, color: PaletteColors.foreground)), .pair([right, wrong])]
    if state.asksNumber {
      blocks.append(.heading(heading(ReviewText.count(.howMany), key: "howMany")))
      let numbers = count.choices.map { choice -> ReviewTapView in
        let selected = state.number == choice.id
        let view = tap(
          choice.text, style: choice.isCounted ? .outlined : selected ? .filled : .neutral, selected: selected, enabled: enabled && !choice.isCounted,
          key: "number:\(choice.id)"
        ) { [weak self] in self?.onNumber?(choice.id) }
        view.isNarrow = true
        return view
      }
      blocks.append(.numbers(numbers))
      let caption = note(ReviewText.countedNumber(count.counted), color: PaletteColors.foregroundMuted)
      blocks.append(.line(caption))
    }
    return blocks + [trouble].compactMap { $0 }
  }

  private func tap(
    _ text: String, icon: String? = nil, style: ReviewTapView.Style, selected: Bool, enabled: Bool, key: String, action: @escaping () -> Void
  ) -> ReviewTapView {
    let view = ReviewTapView(text: text, icon: icon, style: style, enabled: enabled)
    if selected { view.accessibilityTraits.insert(.selected) }
    view.addAction(UIAction { _ in action() }, for: .touchUpInside)
    elements.append((key, view))
    return view
  }

  private func heading(_ text: String, key: String, font: UIFont = headingFont, color: UIColor = PaletteColors.foregroundMuted) -> UILabel {
    let heading = UILabel()
    heading.font = font
    heading.adjustsFontForContentSizeCategory = true
    heading.numberOfLines = 0
    heading.text = text
    heading.textColor = color
    heading.accessibilityTraits = .header
    elements.append((key, heading))
    return heading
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
    let heading = heading(grid.heading, key: "heading")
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

  private func sendButton(_ action: ReviewSendAction, enabled: Bool, quiet: Bool) -> UIView {
    let title: String
    switch action {
    case .send(let count): title = ReviewText.sendTitle(count: count)
    case .confirm(let corrections, let confirmed): title = ReviewText.confirmTitle(corrections: corrections, confirmed: confirmed)
    case .chooseNumber: title = ReviewText.count(.chooseNumber)
    case .report(let number, let corrections): title = ReviewText.reportTitle(number: number, corrections: corrections)
    case .sending: title = ReviewText.text(.sending)
    case .retry: title = ReviewText.text(.retry)
    }
    let button = ReviewTapView(text: title, style: quiet ? .neutral : .filled, enabled: enabled)
    button.addAction(UIAction { [weak self] _ in self?.onSend?() }, for: .touchUpInside)
    elements.append(("send", button))
    return button
  }

  /// Why the answers are not saved, or a muted fact.
  private func note(_ text: String, color: UIColor = PaletteColors.role(.danger)) -> UIView {
    let label = UILabel()
    label.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = text
    label.textColor = color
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
    func height(of view: UIView, width: CGFloat) -> Double {
      Double(ceil(view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude)).height))
    }
    let measured: [ReviewPanelLayout.Block] = blocks.map { block in
      switch block {
      case .cells(let cells):
        let cellWidth = CGFloat(ReviewPanelLayout.cellWidth(count: cells.count, width: Double(width)))
        let stacked = cells.contains { $0.needsStacking(width: cellWidth) }
        cells.forEach { $0.isStacked = stacked }
        return .cells(heights: cells.map { Double($0.requiredHeight(width: cellWidth)) }, minimum: rowHeight)
      case .pair(let views):
        let cellWidth = CGFloat(ReviewPanelLayout.cellWidth(count: views.count, width: Double(width)))
        // With large text a word no longer fits half the width: one button over the other, never a word in two.
        if views.contains(where: { $0.leastWidth > cellWidth }) {
          return .tiles(heights: views.map { height(of: $0, width: inner) }, minimum: Double(ReviewTapView.minimumHeight), columns: 1)
        }
        return .cells(heights: views.map { height(of: $0, width: cellWidth) }, minimum: Double(ReviewTapView.minimumHeight))
      case .numbers(let views):
        let columns = ReviewPanelLayout.numberColumns(widest: Double(views.map(\.widestWord).max() ?? 0), width: Double(width))
        let cellWidth = CGFloat(ReviewPanelLayout.tileWidth(columns: columns, width: Double(width)))
        return .tiles(heights: views.map { height(of: $0, width: cellWidth) }, minimum: Double(ReviewTapView.minimumHeight), columns: columns)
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
