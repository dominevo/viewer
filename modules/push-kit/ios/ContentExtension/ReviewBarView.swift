import UIKit

/// The review bar under the strip: one closed line, and when open the answer chips, the hint or the object list, the
/// status lines and a full-width Send. It draws a `ReviewState` and reports taps; it decides nothing. Laid out by hand so
/// its height at a width is known before it is on screen.
final class ReviewBarView: UIView {
  var onToggle: (() -> Void)?
  var onSelectBox: ((String) -> Void)?
  var onChoose: ((String) -> Void)?
  var onMore: (() -> Void)?
  var onSend: (() -> Void)?

  private enum Block {
    case single(UIView)
    case flow([UIView])
  }

  private static let gap: CGFloat = 8
  private var blocks: [Block] = []

  func render(_ state: ReviewState) {
    subviews.forEach { $0.removeFromSuperview() }
    blocks = []
    blocks.append(.single(header(state)))
    if state.isOpen { appendOpenBlocks(state) }
    for block in blocks {
      switch block {
      case .single(let view): addSubview(view)
      case .flow(let views): views.forEach(addSubview)
      }
    }
    setNeedsLayout()
  }

  func height(forWidth width: CGFloat) -> CGFloat { place(width: width, apply: false) }

  override func layoutSubviews() {
    super.layoutSubviews()
    _ = place(width: bounds.width, apply: true)
  }

  // MARK: blocks

  private func header(_ state: ReviewState) -> UIView {
    let summary = state.summaryBox.map { ReviewText.summary(of: $0) } ?? ""
    let title = [ReviewText.text(.title), summary].filter { !$0.isEmpty }.joined(separator: " · ")
    let chevron = CatalogIconImage.image(for: state.isOpen ? "chevron-up" : "chevron-down", side: 18)
    let view = ReviewTapView(text: title, style: .plain, icon: chevron)
    view.accessibilityLabel = ReviewText.text(state.isOpen ? .close : .open)
    view.accessibilityValue = title
    view.accessibilityTraits = [.button]
    view.addAction(UIAction { [weak self] _ in self?.onToggle?() }, for: .touchUpInside)
    return view
  }

  private func appendOpenBlocks(_ state: ReviewState) {
    if let box = state.selectedBox { appendAnswers(of: box, state: state) }
    if state.showsList {
      for box in state.review.boxes { blocks.append(.single(card(for: box, state: state))) }
    } else if state.review.boxes.count > 1 {
      blocks.append(.single(note(ReviewText.text(.hint), danger: false)))
    }
    if state.expired {
      blocks.append(.single(note(ReviewText.text(.expired), danger: true)))
      return
    }
    if state.notSent { blocks.append(.single(note(ReviewText.text(.notSent), danger: true))) }
    if !state.allAnswered { blocks.append(.single(sendButton(state))) }
  }

  private func appendAnswers(of box: ReviewBox, state: ReviewState) {
    if state.isAnswered(box.id) {
      blocks.append(.single(note(ReviewText.answeredLine(state.answered(box.id)), danger: false)))
    } else {
      let locked = state.sending || state.expired
      var chips: [UIView] = box.answers.filter { !$0.more || state.moreShown.contains(box.id) }.map { answer in
        let chip = ReviewTapView(
          text: answer.text, style: .chip(selected: state.choices[box.id] == answer.id), enabled: !locked)
        chip.accessibilityTraits = state.choices[box.id] == answer.id ? [.button, .selected] : .button
        chip.addAction(UIAction { [weak self] _ in self?.onChoose?(answer.id) }, for: .touchUpInside)
        return chip
      }
      if box.answers.contains(where: \.more), !state.moreShown.contains(box.id) {
        let more = ReviewTapView(text: ReviewText.text(.more), style: .chip(selected: false), enabled: !locked)
        more.addAction(UIAction { [weak self] _ in self?.onMore?() }, for: .touchUpInside)
        chips.append(more)
      }
      if !chips.isEmpty { blocks.append(.flow(chips)) }
    }
    if let result = state.results[box.id], !state.isAnswered(box.id) || isSaved(result) {
      blocks.append(.single(note(ReviewText.resultLine(result), danger: isRefused(result))))
    }
  }

  private func card(for box: ReviewBox, state: ReviewState) -> UIView {
    var detail: String?
    if case .refused? = state.results[box.id] {
      detail = state.results[box.id].map { ReviewText.resultLine($0) }
    } else if let answered = state.answered(box.id) {
      detail = ReviewText.answeredLine(answered)
    } else if let choice = state.choices[box.id] {
      detail = box.text(ofAnswer: choice)
    }
    let text = [box.title, detail].compactMap { $0 }.joined(separator: " — ")
    let view = ReviewTapView(text: text, style: .card(selected: box.id == state.selectedBoxID))
    view.accessibilityTraits = box.id == state.selectedBoxID ? [.button, .selected] : .button
    view.addAction(UIAction { [weak self] _ in self?.onSelectBox?(box.id) }, for: .touchUpInside)
    return view
  }

  private func sendButton(_ state: ReviewState) -> UIView {
    let title: String
    if state.sending {
      title = ReviewText.text(.sending)
    } else if state.notSent {
      title = ReviewText.text(.retry)
    } else {
      title = ReviewText.sendTitle(count: state.sendable.count)
    }
    let button = ReviewTapView(text: title, style: .filled, enabled: state.canSend)
    button.addAction(UIAction { [weak self] _ in self?.onSend?() }, for: .touchUpInside)
    return button
  }

  private func note(_ text: String, danger: Bool) -> UIView {
    let label = UILabel()
    label.font = UIFontMetrics(forTextStyle: .footnote).scaledFont(for: .systemFont(ofSize: 13))
    label.adjustsFontForContentSizeCategory = true
    label.numberOfLines = 0
    label.text = text
    label.textColor = danger ? PaletteColors.role(.danger) : PaletteColors.foregroundMuted
    label.accessibilityLabel = text
    return label
  }

  private func isSaved(_ result: ReviewBoxResult) -> Bool {
    if case .saved = result { return true }
    return false
  }

  private func isRefused(_ result: ReviewBoxResult) -> Bool {
    if case .refused = result { return true }
    return false
  }

  // MARK: layout

  /// Stacks the blocks top to bottom at `width`; with `apply`, the subviews take their frames. Returns the height.
  private func place(width: CGFloat, apply: Bool) -> CGFloat {
    guard width > 0 else { return 0 }
    var y: CGFloat = 0
    for (index, block) in blocks.enumerated() {
      if index > 0 { y += Self.gap }
      switch block {
      case .single(let view):
        let size = view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        let height = ceil(size.height)
        if apply { view.frame = CGRect(x: 0, y: y, width: width, height: height) }
        y += height
      case .flow(let views):
        y += placeFlow(views, width: width, top: y, apply: apply)
      }
    }
    return y
  }

  private func placeFlow(_ views: [UIView], width: CGFloat, top: CGFloat, apply: Bool) -> CGFloat {
    var x: CGFloat = 0
    var y: CGFloat = 0
    var rowHeight: CGFloat = 0
    for view in views {
      let size = view.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
      let w = min(width, ceil(size.width))
      if x > 0, x + w > width {
        x = 0
        y += rowHeight + Self.gap
        rowHeight = 0
      }
      if apply { view.frame = CGRect(x: x, y: top + y, width: w, height: ceil(size.height)) }
      x += w + Self.gap
      rowHeight = max(rowHeight, ceil(size.height))
    }
    return y + rowHeight
  }
}
