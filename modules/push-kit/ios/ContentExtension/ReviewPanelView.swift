import UIKit

/// The review panel, in the place of the device controls while the review picture is selected: the objects as cells of the
/// same grid, the answers of the selected one, the status line and Send. It draws a `ReviewState` and reports taps; it
/// decides nothing. Laid out by hand from `ReviewPanelLayout`, so its height at a width is known before it is on screen.
final class ReviewPanelView: UIView {
  var onSelectBox: ((String) -> Void)?
  var onChoose: ((String) -> Void)?
  var onMore: (() -> Void)?
  var onSend: (() -> Void)?

  private enum Block {
    case cells([ReviewObjectCell])
    case chips([ReviewTapView])
    case line(UIView)

    var views: [UIView] {
      switch self {
      case .cells(let views): return views
      case .chips(let views): return views
      case .line(let view): return [view]
      }
    }
  }

  private var blocks: [Block] = []
  /// The elements in reading order (object, answer, Send), each under a name that survives a redraw.
  private var elements: [(key: String, view: UIView)] = []
  /// Holds the panel's place while the set is read.
  private let placeholder = UIView()

  override init(frame: CGRect) {
    super.init(frame: frame)
    placeholder.backgroundColor = GridCellStyle.placeholderFill
    placeholder.layer.cornerRadius = GridCellStyle.cornerRadius
    addSubview(placeholder)
  }

  required init?(coder: NSCoder) { fatalError("not used") }

  /// nil while the set is on its way: the placeholder alone.
  func render(_ state: ReviewState?) {
    // Every part is made again, which would throw VoiceOver back to the top of the notification.
    let focused = elements.first { $0.view.accessibilityElementIsFocused() }?.key
    blocks.flatMap(\.views).forEach { $0.removeFromSuperview() }
    elements = []
    blocks = state.map(makeBlocks) ?? []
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
      return CGFloat(ReviewPanelLayout.reservedHeight(rowHeight: rowHeight, tapHeight: tapHeight))
    }
    return CGFloat(placed(width: width).height)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let width = Double(bounds.width)
    placeholder.frame = CGRect(ReviewPanelLayout.reservedFrame(width: width, rowHeight: rowHeight, tapHeight: tapHeight))
    for (block, frames) in zip(blocks, placed(width: bounds.width).frames) {
      for (view, frame) in zip(block.views, frames) { view.frame = CGRect(frame) }
    }
  }

  private var rowHeight: Double { GridCellStyle.rowHeight(compatibleWith: traitCollection) }
  private var tapHeight: Double { Double(ReviewTapView.oneLineHeight) }

  // MARK: blocks

  private func makeBlocks(_ state: ReviewState) -> [Block] {
    var blocks: [Block] = [.cells(state.cells().map { cell in objectCell(cell, state: state) })]
    if let box = state.selectedBox, !state.isAnswered(box.id) {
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
    view.accessibilityLabel = box.map { ReviewText.accessibilityLabel(of: $0, answered: nil) } ?? cell.title
    view.addAction(UIAction { [weak self] _ in self?.onSelectBox?(cell.id) }, for: .touchUpInside)
    elements.append(("box:\(cell.id)", view))
    return view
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
        return .cells(heights: cells.map { Double($0.requiredHeight(width: cellWidth)) }, minimum: rowHeight)
      case .chips(let chips): return .chips(chips.map(size))
      case .line(let view): return .line(height: size(view).height)
      }
    }
    return ReviewPanelLayout.place(measured, width: Double(width))
  }
}
