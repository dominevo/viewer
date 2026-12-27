import Foundation

/// One answer picked for one box, as it goes to the hub.
public struct ReviewAnswerChoice: Equatable {
  public let boxID: String
  public let answerID: String
  /// The box around the object is imprecise. Never beside "nothing there".
  public let boxOff: Bool
  /// Nobody tapped a label on this box: the current one goes as it stood.
  public let untouched: Bool
  public init(boxID: String, answerID: String, boxOff: Bool = false, untouched: Bool = false) {
    self.boxID = boxID
    self.answerID = answerID
    self.boxOff = boxOff
    self.untouched = untouched
  }

  public var isCorrection: Bool { answerID != ReviewAnswerID.correct || boxOff }
}

/// What the hub said about one box of a send, as it came.
public enum ReviewWireResult: Equatable {
  case saved
  /// Somebody answered this box first; that answer stands.
  case already(ReviewAnswered?)
  /// `text` is the hub's own wording, shown as received.
  case refused(text: String?)
}

/// What a box shows after a send: the wire result, with the answer a save settled.
public enum ReviewBoxResult: Equatable {
  case saved(answerID: String, boxOff: Bool = false)
  /// Somebody answered this box first; that answer stands.
  case already(ReviewAnswered?)
  /// `text` is the hub's own wording, shown as received.
  case refused(text: String?)
}

public struct ReviewResultEntry: Equatable {
  public let boxID: String
  public let result: ReviewWireResult
  public init(boxID: String, result: ReviewWireResult) {
    self.boxID = boxID
    self.result = result
  }
}

/// How a send ended.
public enum ReviewSendOutcome: Equatable {
  /// `count` is nil when none was sent, and when the reply does not say.
  case results([ReviewResultEntry], count: ReviewCountResult? = nil)
  /// The request did not reach the hub or came back unreadable: nothing is known to be saved; a repeat is safe.
  case notSent
  /// The hub would not take this request (400 / 413): nothing was saved, the set is still there and the panel stays usable.
  case refused
  /// The set is gone (expired) or the camera cannot be reviewed any more: asking again changes nothing.
  case unavailable
  /// The hub refused this device's credential: nothing was saved and asking again changes nothing.
  case credentialRefused
}

/// Why nothing can be sent any more.
public enum ReviewEnd: Equatable { case expired, credentialRefused }

/// The review panel as a value: which box is selected, what is chosen per box, what can be sent and what came back. Every
/// change returns a new value; the view only draws it.
public struct ReviewState: Equatable {
  public let review: ReviewSet
  public private(set) var selectedBoxID: String?
  /// Boxes whose "Something else" or "Another animal" entry is open.
  public private(set) var moreShown: Set<String> = []
  /// The answers somebody tapped. A box with labels is sent without one too, with its current label.
  public private(set) var choices: [String: String] = [:]
  /// Boxes whose switch says the box is imprecise.
  private var boxesOff: Set<String> = []
  public private(set) var sending = false
  public private(set) var notSent = false
  /// Set by the send that found it out.
  public private(set) var ended: ReviewEnd?
  /// The hub's own words for that end, when it sent some.
  private(set) var endText: String?
  public private(set) var results: [String: ReviewBoxResult] = [:]
  /// Every answer of the last send stands at the hub: saved now, or by an earlier send whose reply was lost. One that
  /// somebody else answered otherwise was not saved, and says so before anything closes.
  public private(set) var fullySaved = false
  private var inFlight: [ReviewAnswerChoice] = []
  /// The question about the count (`ReviewCount`), empty in a review without one.
  var countProgress = ReviewCountProgress()
  private var countInFlight: ReviewCountAnswer?
  /// The last send carried the count.
  private(set) var sentCount = false

  public init(review: ReviewSet) {
    self.review = review
    // The count is asked first: no object is open until it is tapped.
    guard review.count == nil else { return }
    self.selectedBoxID = review.subject?.id ?? review.boxes.first { $0.answered == nil }?.id ?? review.boxes.first?.id
  }

  public var selectedBox: ReviewBox? { selectedBoxID.flatMap { review.box(id: $0) } }

  // MARK: answers

  /// What a box has answered: its own answer from the hub, or the one a send just settled.
  public func answered(_ boxID: String, preferredLanguages: [String] = Locale.preferredLanguages) -> ReviewAnswered? {
    guard let box = review.box(id: boxID) else { return nil }
    switch results[boxID] {
    case .saved(let answerID, let boxOff)?:
      let words = ReviewText.answerWords(answerID, boxOff: boxOff, of: box, preferredLanguages: preferredLanguages)
      return ReviewAnswered(answerID: answerID, text: words, boxOff: boxOff)
    case .already(let found)?:
      return (found ?? box.answered).map { worded($0, by: box) }
    default: return box.answered.map { worded($0, by: box) }
    }
  }

  private func worded(_ answer: ReviewAnswered, by box: ReviewBox) -> ReviewAnswered {
    ReviewAnswered(answerID: answer.answerID, text: answer.text ?? box.text(ofAnswer: answer.answerID), boxOff: answer.boxOff)
  }

  /// Also when the hub said an answer stands without saying which.
  public func isAnswered(_ boxID: String) -> Bool {
    if case .already? = results[boxID] { return true }
    return answered(boxID) != nil
  }

  public var allAnswered: Bool { !review.boxes.isEmpty && review.boxes.allSatisfy { isAnswered($0.id) } }

  /// The answers to send, in box order, of the boxes still unanswered: every one with labels, and one without only when an
  /// answer was chosen for it.
  public var sendable: [ReviewAnswerChoice] {
    review.boxes.compactMap { box in
      guard !isAnswered(box.id) else { return nil }
      if let label = label(of: box) {
        let off = isBoxOff(box)
        return ReviewAnswerChoice(
          boxID: box.id, answerID: label.id, boxOff: off, untouched: choices[box.id] == nil && label.isCurrent && !off)
      }
      return choices[box.id].map { ReviewAnswerChoice(boxID: box.id, answerID: $0) }
    }
  }

  /// "Nothing there" leaves no box to call imprecise, whatever the switch said before.
  public func isBoxOff(_ box: ReviewBox) -> Bool { boxesOff.contains(box.id) && label(of: box)?.id != ReviewAnswerID.nothing }

  private func isOpen(_ box: ReviewBox) -> Bool { !sending && ended == nil && !isAnswered(box.id) }

  /// What the Send button sends. With a number that is the number and the corrections, never the objects nobody corrected.
  private var pending: (answers: [ReviewAnswerChoice], count: ReviewCountAnswer?) {
    guard asksCount, countProgress.draft != nil else { return (sendable, nil) }
    guard let count = countProgress.answer else { return ([], nil) }
    return (count == .right ? [] : sendable.filter(\.isCorrection), count)
  }

  public var canSend: Bool { !sending && ended == nil && (pending.count != nil || !pending.answers.isEmpty) }

  /// An object of a count that will be sent as something else than it is.
  func isCorrected(_ boxID: String) -> Bool { review.count != nil && sendable.contains { $0.boxID == boxID && $0.isCorrection } }

  func with(_ progress: ReviewCountProgress) -> ReviewState {
    var next = self
    next.countProgress = progress
    return next
  }

  // MARK: changes

  /// A tap on a box of the picture, or on its cell.
  public func selecting(_ boxID: String) -> ReviewState {
    guard review.box(id: boxID) != nil, showsObjects else { return self }
    var next = self
    // Under a count no object has to be open: a second tap folds its labels.
    next.selectedBoxID = review.count != nil && selectedBoxID == boxID ? nil : boxID
    return next
  }

  public func revealingMore() -> ReviewState {
    guard let id = selectedBoxID else { return self }
    var next = self
    next.moreShown.insert(id)
    return next
  }

  /// Back from "Another animal" to the first labels.
  public func hidingMore() -> ReviewState {
    guard let id = selectedBoxID else { return self }
    var next = self
    next.moreShown.remove(id)
    return next
  }

  /// Picks an answer for the selected box. Among labels one is always chosen; picking a chosen answer again takes it back.
  /// Ignored while sending, for an answered box and for an answer the box does not list.
  public func choosing(_ answerID: String) -> ReviewState {
    guard let box = selectedBox, isOpen(box) else { return self }
    var next = self
    if box.hasLabels {
      guard box.label(id: answerID) != nil else { return self }
      next.choices[box.id] = answerID
    } else {
      guard box.answers.contains(where: { $0.id == answerID }) else { return self }
      next.choices[box.id] = choices[box.id] == answerID ? nil : answerID
    }
    next.dropRefusal(of: box)
    return next
  }

  /// The tap on an answer in the panel: it is chosen, and the next object nobody judged yet is selected, in order and round to
  /// the start. An answer taken back stays, and so does the last one: Send is what is next. Under a count the labels fold instead.
  public func answeringOnScreen(_ answerID: String) -> ReviewState {
    let chosen = choosing(answerID)
    guard chosen != self, let id = selectedBoxID, chosen.choices[id] != nil,
      let index = review.boxes.firstIndex(where: { $0.id == id })
    else { return chosen }
    if review.count != nil {
      var folded = chosen
      folded.selectedBoxID = nil
      return folded
    }
    let waiting = (review.boxes[(index + 1)...] + review.boxes[..<index]).first { chosen.choices[$0.id] == nil && !chosen.isAnswered($0.id) }
    return waiting.map { chosen.selecting($0.id) } ?? chosen
  }

  /// The "imprecise box" switch of the selected box; only where it is offered.
  public func markingBoxOff(_ off: Bool) -> ReviewState {
    guard let box = selectedBox, isOpen(box), let label = label(of: box), label.id != ReviewAnswerID.nothing else { return self }
    var next = self
    if off { next.boxesOff.insert(box.id) } else { next.boxesOff.remove(box.id) }
    next.dropRefusal(of: box)
    return next
  }

  /// A refusal's line belongs to the choice it refused.
  private mutating func dropRefusal(of box: ReviewBox) {
    if case .refused? = results[box.id] { results[box.id] = nil }
  }

  /// Starts a send: the answers to POST with the state that says so. nil when one is already running or nothing can go,
  /// which is what keeps a double tap from sending twice.
  public func beginningSend() -> (state: ReviewState, answers: [ReviewAnswerChoice], count: ReviewCountAnswer?)? {
    guard canSend else { return nil }
    let (answers, count) = pending
    return (starting(answers, count: count), answers, count)
  }

  private func starting(_ answers: [ReviewAnswerChoice], count: ReviewCountAnswer? = nil) -> ReviewState {
    var next = self
    next.sending = true
    next.notSent = false
    next.fullySaved = false
    next.inFlight = answers
    next.countInFlight = count
    next.sentCount = count != nil
    if count != nil { next.countProgress.trouble = nil }
    return next
  }

  /// One tap that sends (the watch): the answer replaces every choice still held, so only the box on screen goes, and the
  /// send starts at once. The same answer again after a send that failed is a repeat, never a take-back. nil while a send
  /// runs, for an answered box and for an answer the box does not list. With labels it is any of them, or an answer the hub
  /// still lists beside them; nothing goes with it, and no other box is confirmed.
  public func answering(_ answerID: String) -> (state: ReviewState, answers: [ReviewAnswerChoice])? {
    guard let box = selectedBox, isOpen(box), box.text(ofAnswer: answerID) != nil else { return nil }
    var next = self
    next.choices = [box.id: answerID]
    next.dropRefusal(of: box)
    let answers = [ReviewAnswerChoice(boxID: box.id, answerID: answerID)]
    return (next.starting(answers), answers)
  }

  public func finishing(_ outcome: ReviewSendOutcome) -> ReviewState {
    guard sending else { return self }
    var next = self
    next.sending = false
    switch outcome {
    case .notSent where countInFlight != nil: next.countProgress = countProgress.receiving(nil)
    case .notSent: next.notSent = true
    case .unavailable: next.ended = .expired
    case .credentialRefused: next.ended = .credentialRefused
    // Every box that was sent says it was not saved, in the words a box the hub refused already uses; the choices stay.
    case .refused:
      for sent in inFlight { next.results[sent.boxID] = .refused(text: nil) }
      if countInFlight != nil {
        next.countProgress = countProgress.receiving(.refused(reason: nil, text: ReviewText.text(.refused)))
      }
    case .results(let entries, let count):
      for sent in inFlight {
        switch entries.first(where: { $0.boxID == sent.boxID })?.result {
        case .saved?: next.results[sent.boxID] = .saved(answerID: sent.answerID, boxOff: sent.boxOff); next.choices[sent.boxID] = nil
        case .already(let found)?: next.results[sent.boxID] = .already(found); next.choices[sent.boxID] = nil
        case .refused(let text)?: next.results[sent.boxID] = .refused(text: text)
        // The hub left this box out: nothing says it was saved, the choice stays and a repeat is safe.
        case nil: next.results[sent.boxID] = .refused(text: nil)
        }
      }
      if countInFlight != nil {
        next.countProgress = countProgress.receiving(count)
        if case .refused(reason: "expired", let text)? = count {
          next.ended = .expired
          next.endText = text
        }
      }
      next.fullySaved =
        !(inFlight.isEmpty && countInFlight == nil) && inFlight.allSatisfy(next.stands) && (countInFlight == nil || next.countStanding()?.isOwn == true)
    }
    next.inFlight = []
    next.countInFlight = nil
    return next
  }

  /// Whether the hub holds this very answer.
  private func stands(_ sent: ReviewAnswerChoice) -> Bool {
    switch results[sent.boxID] {
    case .saved?: return true
    case .already(let found)?: return found.map { Self.standing($0.answerID, $0.boxOff) == Self.standing(sent.answerID, sent.boxOff) } ?? false
    case .refused?, nil: return false
    }
  }

  /// One spelling for the one answer that has two: `correct` with an imprecise box is `box-off`.
  private static func standing(_ answerID: String, _ boxOff: Bool) -> [String] {
    if answerID == ReviewAnswerID.boxOff || (answerID == ReviewAnswerID.correct && boxOff) { return [ReviewAnswerID.boxOff] }
    return boxOff ? [answerID, ReviewAnswerID.boxOff] : [answerID]
  }
}
