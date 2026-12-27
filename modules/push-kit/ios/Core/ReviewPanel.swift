import Foundation

/// The one panel slot under the picture strip has two alternatives (planning#1499). Which one is there follows from the
/// selected picture alone: there is no open flag to keep in step with it.
public enum NotificationPanel: Equatable {
  /// The content area, the answer block and the device controls.
  case general
  /// The objects of the review, their answers and Send.
  case review

  public static func shown(selected: String?) -> NotificationPanel {
    selected == MediaTileModel.reviewTileID ? .review : .general
  }

  /// What a part of `owner`'s panel does with its place while this panel is shown: a part of the other panel takes none.
  /// Its own state is untouched, so it is back as it was when its panel is.
  public func part(_ state: ContentSizing.PartState, of owner: NotificationPanel) -> ContentSizing.PartState {
    owner == self ? state : .hidden
  }
}

/// Where the review of the notification on screen stands.
public enum ReviewPhase: Equatable {
  /// The push names no review, or no credential can read it: no tile, everything as without the feature.
  case absent
  case loading
  /// The set and its frame are in.
  case ready
  /// It could not be read now; asked again when its tile is tapped.
  case failed
  /// It expired: asking again changes nothing.
  case gone
  /// The hub refused this device's credential: asking again changes nothing, and the review itself is still there.
  case denied

  public static func atOpen(hasReference: Bool, hasCredentials: Bool) -> ReviewPhase {
    hasReference && hasCredentials ? .loading : .absent
  }

  public static func after(_ failure: ReviewClient.LoadFailure) -> ReviewPhase {
    switch failure {
    case .gone: return .gone
    case .unauthorized: return .denied
    case .refused, .rejected, .unavailable: return .failed
    }
  }

  public var hasTile: Bool { self != .absent }
  /// A review that could not be read has nothing to put in the pane.
  public var canBeSelected: Bool { self == .loading || self == .ready }
  public var canRetry: Bool { self == .failed }
}

/// One object of the panel, as its cell shows it.
public struct ReviewCell: Equatable {
  /// `corrected` is what changes about an object; `settled` is a muted fact.
  public enum Tone: Equatable { case chosen, corrected, settled, refused }

  /// The line under the title.
  public struct Detail: Equatable {
    public let text: String
    public let tone: Tone
    public init(text: String, tone: Tone) {
      self.text = text
      self.tone = tone
    }
  }

  public let id: String
  /// The catalog icon of the object's label; nil for one shown without labels.
  public let icon: String?
  public let title: String
  public let detail: Detail?
  public let isSelected: Bool
  /// It wears the accent edge: the selected one, and under a count one that will be sent corrected.
  public let isMarked: Bool
}

/// What the Send button is now.
public enum ReviewSendAction: Equatable {
  case send(count: Int)
  /// Objects with labels: every one goes, changed or confirmed as it stands.
  case confirm(corrections: Int, confirmed: Int)
  /// "Wrong" was tapped and the number is missing: nothing can go yet.
  case chooseNumber
  /// The real number, in its own text, with the objects corrected beside it.
  case report(number: String, corrections: Int)
  case sending
  /// The last send did not save what is still chosen: the same button repeats it.
  case retry
}

extension ReviewState {
  /// Every object in the hub's order, so a cell never moves when another is picked.
  public func cells(preferredLanguages: [String] = Locale.preferredLanguages) -> [ReviewCell] {
    review.boxes.map { box in
      let label = isAnswered(box.id) ? nil : label(of: box)
      return ReviewCell(
        id: box.id, icon: label?.icon, title: label?.text ?? ReviewText.summary(of: box, preferredLanguages: preferredLanguages),
        detail: detail(of: box, preferredLanguages: preferredLanguages), isSelected: box.id == selectedBoxID,
        isMarked: box.id == selectedBoxID || isCorrected(box.id))
    }
  }

  private func detail(of box: ReviewBox, preferredLanguages: [String]) -> ReviewCell.Detail? {
    if let result = results[box.id] {
      var tone = ReviewCell.Tone.settled
      if case .refused = result { tone = .refused }
      // The answer that stands, in the box's own words when the hub sent only its id.
      var shown = result
      if case .already = result { shown = .already(answered(box.id)) }
      return ReviewCell.Detail(text: ReviewText.resultLine(shown, preferredLanguages: preferredLanguages), tone: tone)
    }
    if let answered = answered(box.id) {
      return ReviewCell.Detail(text: ReviewText.answeredLine(answered, preferredLanguages: preferredLanguages), tone: .settled)
    }
    if let label = label(of: box) { return labelDetail(of: box, label: label, preferredLanguages: preferredLanguages) }
    return choices[box.id].flatMap { box.text(ofAnswer: $0) }.map { ReviewCell.Detail(text: $0, tone: .chosen) }
  }

  /// What the object was called before, else that its box is imprecise, else how sure the detection was.
  private func labelDetail(of box: ReviewBox, label: ReviewLabel, preferredLanguages: [String]) -> ReviewCell.Detail? {
    if !label.isCurrent, let before = box.currentLabel {
      return ReviewCell.Detail(text: ReviewText.was(before.text, preferredLanguages: preferredLanguages), tone: .corrected)
    }
    if isBoxOff(box) { return ReviewCell.Detail(text: ReviewText.text(.boxOffShort, preferredLanguages: preferredLanguages), tone: .corrected) }
    return ReviewText.percent(box.score).map { ReviewCell.Detail(text: "\($0)%", tone: .settled) }
  }

  /// nil when nothing can be sent any more: every object is answered, or the review ended. A count without objects has no button
  /// until a number is asked, "Right" sends by itself.
  public var sendAction: ReviewSendAction? {
    if sending { return showsObjects || asksNumber || review.count == nil ? .sending : nil }
    guard ended == nil else { return nil }
    if asksCount {
      if countProgress.retries, countProgress.answer != nil { return .retry }
      if asksNumber {
        guard let number, let choice = review.count?.choice(number) else { return .chooseNumber }
        return .report(number: choice.text, corrections: sendable.filter(\.isCorrection).count)
      }
    }
    guard !allAnswered, review.count == nil || !review.boxes.isEmpty else { return nil }
    let pending = sendable
    let refused = !pending.isEmpty && pending.allSatisfy { if case .refused? = results[$0.boxID] { return true } else { return false } }
    if notSent || refused { return .retry }
    guard !pending.isEmpty, pending.allSatisfy({ review.box(id: $0.boxID)?.hasLabels == true }) else { return .send(count: pending.count) }
    let corrections = pending.filter(\.isCorrection).count
    return .confirm(corrections: corrections, confirmed: pending.count - corrections)
  }
}

/// Where the parts of the review panel go. The object cells are the device grid's cells: their frames, and the edges and
/// gaps of everything under them, come from `ControlGrid`, so the two panels line up without a number of their own.
public enum ReviewPanelLayout {
  public struct Size: Equatable {
    public let width: Double
    public let height: Double
    public init(width: Double, height: Double) {
      self.width = width
      self.height = height
    }
  }

  public enum Block: Equatable {
    /// The object cells: what each needs, and the grid's base row.
    case cells(heights: [Double], minimum: Double)
    /// The answers, wrapping.
    case chips([Size])
    /// The words over the block that follows, close to it.
    case heading(height: Double)
    /// The labels: cells of one size in `columns`.
    case tiles(heights: [Double], minimum: Double, columns: Int)
    /// A note or Send, across the whole width.
    case line(height: Double)
  }

  /// Between two blocks; the rows inside one are `ControlGrid.rowGap` apart.
  private static let blockGap = ControlGrid.columnGap

  /// Two columns as in the device grid; a single object takes the whole row.
  public static func columns(count: Int) -> Int { min(max(count, 1), ControlGrid.columnCount) }

  public static func cellWidth(count: Int, width: Double) -> Double {
    ControlGrid.cellWidth(width: width, columns: columns(count: count))
  }

  /// The width inside the margins, for a chip, a note or Send.
  public static func innerWidth(_ width: Double) -> Double { ControlGrid.cellWidth(width: width, columns: 1) }

  /// Between two label tiles, both ways.
  public static let tileGap: Double = 8
  /// The numbers of a count: all in one row, wrapping only when large text no longer fits its cell.
  public static func numberColumns(widest: Double, width: Double) -> Int {
    tileWidth(columns: 7, width: width) - 2 * tileInset >= widest ? 7 : 4
  }

  /// A tile's own air, left and right of its word.
  public static let tileInset: Double = 4

  public static func tileWidth(columns: Int, width: Double) -> Double {
    (innerWidth(width) - tileGap * Double(columns - 1)) / Double(columns)
  }

  /// Four in a row, fewer when the widest single word would not fit its tile (large text): a word is never broken.
  public static func tileColumns(widestWord: Double, width: Double) -> Int {
    [4, 3, 2].first { tileWidth(columns: $0, width: width) - 2 * tileInset >= widestWord } ?? 1
  }

  /// One list of frames per block, in the order of its parts, and the height of the whole panel.
  public static func place(_ blocks: [Block], width: Double) -> (frames: [[ReviewRect]], height: Double) {
    let inner = innerWidth(width)
    let left = PanelMargins.side
    var frames: [[ReviewRect]] = []
    var bottom = PanelMargins.top
    var gap = 0.0
    for block in blocks {
      let top = bottom + gap
      gap = blockGap
      let placed: [ReviewRect]
      switch block {
      case .cells(let heights, let minimum):
        let columns = columns(count: heights.count)
        let rows = ControlGrid.rowHeights(cellHeights: heights, width: width, minimum: minimum, columns: columns)
        placed = ControlGrid.cellFrames(rowHeights: rows, count: heights.count, width: width, columns: columns, top: top)
      case .chips(let sizes): placed = flow(sizes, left: left, top: top, width: inner)
      case .heading(let height):
        placed = [ReviewRect(x: left, y: top, width: inner, height: height)]
        gap = tileGap
      case .tiles(let heights, let minimum, let columns):
        let tile = tileWidth(columns: columns, width: width)
        let height = max(minimum, heights.max() ?? minimum)
        placed = heights.indices.map { index in
          ReviewRect(
            x: left + Double(index % columns) * (tile + tileGap), y: top + Double(index / columns) * (height + tileGap), width: tile,
            height: height)
        }
      case .line(let height): placed = [ReviewRect(x: left, y: top, width: inner, height: height)]
      }
      frames.append(placed)
      bottom = placed.map { $0.y + $0.height }.max() ?? bottom
    }
    return (frames, frames.isEmpty ? 0 : bottom + PanelMargins.belowLastRow)
  }

  private static func flow(_ sizes: [Size], left: Double, top: Double, width: Double) -> [ReviewRect] {
    var x = left
    var y = top
    var rowHeight = 0.0
    return sizes.map { size in
      let taken = min(size.width, width)
      if x > left, x + taken > left + width {
        x = left
        y += rowHeight + ControlGrid.rowGap
        rowHeight = 0
      }
      let frame = ReviewRect(x: x, y: y, width: taken, height: size.height)
      x += taken + ControlGrid.columnGap
      rowHeight = max(rowHeight, size.height)
      return frame
    }
  }

  // MARK: while it loads

  /// The usual panel: a row of objects, the heading and two rows of labels, the switch, Send. Held from the start, so it
  /// does not grow under the eye.
  public static func reservedHeight(rowHeight: Double, tapHeight: Double, headingHeight: Double, tileHeight: Double) -> Double {
    rowHeight + headingHeight + 2 * tileHeight + 2 * tapHeight + 2 * tileGap + 3 * blockGap + PanelMargins.vertical
  }

  /// The placeholder block, inside the same margins the panel will have.
  public static func reservedFrame(width: Double, height: Double) -> ReviewRect { ControlGrid.blockFrame(width: width, height: height) }
}
