import Foundation

/// One answer picked for one box, as it goes to the hub.
public struct ReviewAnswerChoice: Equatable {
  public let boxID: String
  public let answerID: String
  public init(boxID: String, answerID: String) {
    self.boxID = boxID
    self.answerID = answerID
  }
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
  case saved(answerID: String)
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
  case results([ReviewResultEntry])
  /// The request did not reach the hub or came back unreadable: nothing is known to be saved; a repeat is safe.
  case notSent
  /// The hub would not take this request (400 / 413): nothing was saved, the set is still there and the bar stays usable.
  case refused
  /// The set is gone (expired) or the credential was refused: asking again changes nothing.
  case unavailable
}

/// The review bar as a value: which box is selected, what is chosen per box, what can be sent and what came back. Every
/// change returns a new value; the view only draws it.
public struct ReviewState: Equatable {
  public let review: ReviewSet
  public private(set) var selectedBoxID: String?
  public private(set) var isOpen = false
  /// The list of objects appears once a box other than the starting one was tapped.
  public private(set) var listShown = false
  /// Boxes whose "Something else" entry was opened.
  public private(set) var moreShown: Set<String> = []
  public private(set) var choices: [String: String] = [:]
  public private(set) var sending = false
  public private(set) var notSent = false
  /// The set expired or the credential was refused while sending.
  public private(set) var expired = false
  public private(set) var results: [String: ReviewBoxResult] = [:]
  private let startBoxID: String?
  private var inFlight: [ReviewAnswerChoice] = []

  public init(review: ReviewSet) {
    self.review = review
    let start = review.subject?.id ?? review.boxes.first { $0.answered == nil }?.id ?? review.boxes.first?.id
    self.startBoxID = start
    self.selectedBoxID = start
  }

  public var selectedBox: ReviewBox? { selectedBoxID.flatMap { review.box(id: $0) } }

  /// The box the closed bar speaks of: the notified subject, else the first box.
  public var summaryBox: ReviewBox? { review.subject ?? review.boxes.first }

  public var showsList: Bool { listShown && review.boxes.count > 1 }

  // MARK: answers

  /// What a box has answered: its own answer from the hub, or the one a send just settled.
  public func answered(_ boxID: String) -> ReviewAnswered? {
    guard let box = review.box(id: boxID) else { return nil }
    switch results[boxID] {
    case .saved(let answerID)?: return ReviewAnswered(answerID: answerID, text: box.text(ofAnswer: answerID))
    case .already(let found)?:
      return (found ?? box.answered).map { ReviewAnswered(answerID: $0.answerID, text: $0.text ?? box.text(ofAnswer: $0.answerID)) }
    default: return box.answered.map { ReviewAnswered(answerID: $0.answerID, text: $0.text ?? box.text(ofAnswer: $0.answerID)) }
    }
  }

  public func isAnswered(_ boxID: String) -> Bool { answered(boxID) != nil }

  public var allAnswered: Bool { !review.boxes.isEmpty && review.boxes.allSatisfy { isAnswered($0.id) } }

  /// The answers to send, in box order: a choice on a box that is still unanswered.
  public var sendable: [ReviewAnswerChoice] {
    review.boxes.compactMap { box in
      guard !isAnswered(box.id), let answerID = choices[box.id], box.answers.contains(where: { $0.id == answerID }) else {
        return nil
      }
      return ReviewAnswerChoice(boxID: box.id, answerID: answerID)
    }
  }

  public var canSend: Bool { !sending && !expired && !sendable.isEmpty }

  // MARK: changes

  public func toggled() -> ReviewState {
    var next = self
    next.isOpen.toggle()
    return next
  }

  /// A tap on a box opens the bar on it, also from closed.
  public func selecting(_ boxID: String) -> ReviewState {
    guard review.box(id: boxID) != nil else { return self }
    var next = self
    next.isOpen = true
    next.selectedBoxID = boxID
    if boxID != startBoxID { next.listShown = true }
    return next
  }

  public func revealingMore() -> ReviewState {
    guard let id = selectedBoxID else { return self }
    var next = self
    next.moreShown.insert(id)
    return next
  }

  /// Picks an answer for the selected box; picking the chosen one again takes it back. Ignored while sending, for an
  /// answered box and for an answer the box does not list.
  public func choosing(_ answerID: String) -> ReviewState {
    guard !sending, !expired, let box = selectedBox, !isAnswered(box.id), box.answers.contains(where: { $0.id == answerID })
    else { return self }
    var next = self
    if choices[box.id] == answerID { next.choices[box.id] = nil } else { next.choices[box.id] = answerID }
    // A refusal's line belongs to the choice it refused.
    if case .refused? = next.results[box.id] { next.results[box.id] = nil }
    return next
  }

  /// Starts a send: the answers to POST with the state that says so. nil when one is already running or nothing can go,
  /// which is what keeps a double tap from sending twice.
  public func beginningSend() -> (state: ReviewState, answers: [ReviewAnswerChoice])? {
    guard canSend else { return nil }
    let answers = sendable
    var next = self
    next.sending = true
    next.notSent = false
    next.inFlight = answers
    return (next, answers)
  }

  /// One tap that sends (the watch): the answer replaces every choice still held, so only the box on screen goes, and the
  /// send starts at once. The same answer again after a send that failed is a repeat, never a take-back. nil while a send
  /// runs, for an answered box and for an answer the box does not list.
  public func answering(_ answerID: String) -> (state: ReviewState, answers: [ReviewAnswerChoice])? {
    guard !sending, !expired, let box = selectedBox, !isAnswered(box.id), box.answers.contains(where: { $0.id == answerID })
    else { return nil }
    var next = self
    next.choices = [box.id: answerID]
    if case .refused? = next.results[box.id] { next.results[box.id] = nil }
    return next.beginningSend()
  }

  public func finishing(_ outcome: ReviewSendOutcome) -> ReviewState {
    guard sending else { return self }
    var next = self
    next.sending = false
    switch outcome {
    case .notSent: next.notSent = true
    case .unavailable: next.expired = true
    // Every box that was sent says it was not saved, in the words a box the hub refused already uses; the choices stay.
    case .refused: for sent in inFlight { next.results[sent.boxID] = .refused(text: nil) }
    case .results(let entries):
      for sent in inFlight {
        switch entries.first(where: { $0.boxID == sent.boxID })?.result {
        case .saved?: next.results[sent.boxID] = .saved(answerID: sent.answerID); next.choices[sent.boxID] = nil
        case .already(let found)?: next.results[sent.boxID] = .already(found); next.choices[sent.boxID] = nil
        case .refused(let text)?: next.results[sent.boxID] = .refused(text: text)
        // The hub left this box out: nothing says it was saved, the choice stays and a repeat is safe.
        case nil: next.results[sent.boxID] = .refused(text: nil)
        }
      }
    }
    next.inFlight = []
    return next
  }
}
