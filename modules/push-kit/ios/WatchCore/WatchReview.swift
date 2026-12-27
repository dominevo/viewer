import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The watch's detection review as a value (planning#1499): one object at a time, one tap sends at once. It is the shared
/// `ReviewState` seen through a small screen; every change returns a new value and the views only draw it. "Saved" is
/// reached from one place only, the hub's own answer for that object.
public struct WatchReview: Equatable {
  /// What a hub call came back with, apart from the transport that made it.
  public enum Reply: Equatable {
    case response(status: Int, body: Data)
    case unpaired
    case unreachable
    case oversize

    fileprivate var body: Swift.Result<Data, Problem> {
      switch self {
      case .unpaired: return .failure(.unpaired)
      case .unreachable: return .failure(.unreachable)
      case .oversize: return .failure(.failed)
      case .response(let status, let data):
        return ReviewClient.body(of: LiveGrant.Response(status: status, body: data)).mapError(Problem.init)
      }
    }
  }

  /// Why there is no review to show. Only a cause that may pass is worth asking again.
  public enum Problem: Error, Equatable, CaseIterable {
    case expired, credential, noAccess, cameraGone, cameraDisabled, unpaired, unreachable, noPicture, failed, nothing

    public var retries: Bool { self == .unreachable || self == .noPicture || self == .failed }

    init(_ failure: ReviewClient.LoadFailure) {
      switch failure {
      case .unauthorized: self = .credential
      case .gone: self = .expired
      case .refused("camera-gone"): self = .cameraGone
      case .refused("camera-disabled"): self = .cameraDisabled
      case .refused: self = .noAccess
      case .rejected, .unavailable: self = .failed
      }
    }
  }

  /// Why the last answer is not saved; the object stays on screen with its answers.
  public enum Trouble: Equatable {
    case unreachable
    case notSent
    /// The hub's own wording when it sent one.
    case refused(String?)
  }

  public enum Screen: Equatable {
    case loading
    case problem(Problem)
    /// "Counted 2. Is it right?" (planning#1650), before any object.
    case count
    /// It was wrong: the real number, turned with the crown.
    case number
    /// The answer about the count that stands, in the hub's words.
    case counted(saved: Bool)
    /// The object and its answers.
    case question
    /// "Something else": which object it is.
    case other
    /// The object has an answer: `saved` when this send was the one taken, false when an answer already stood. That one may
    /// be somebody else's or the wearer's own, sent again after a send whose reply was lost.
    case done(saved: Bool)
  }

  public enum Option: Hashable {
    case answer(String)
    case other
  }

  /// The picture of the set, which comes after it (planning#1634). It has a place, a failure and a retry of its own.
  public enum Picture: Equatable {
    case loading
    case shown
    case failed(Problem)
  }

  /// What the page still has to ask the hub for.
  public enum Missing: Equatable { case set, picture }

  /// The longest side the watch draws a frame at, and the width it asks the hub for.
  public static let pictureSide = 1280

  private enum Stage: Equatable {
    case loading
    case problem(Problem)
    case ready(ReviewState)
  }

  /// The plane of every review call. The hub answers 401 `scope` to a watch that may not review, and on the live plane that
  /// word would unpair a watch whose credential is fine for everything else.
  public static let plane = WatchBearerPlane.controls

  private static let objectPrefix = "wrong-as:"

  private var stage = Stage.loading
  private var asksOther = false
  /// The count is behind: the objects have the screen.
  private var pastCount = false
  /// The number the crown is on: an index of the hub's choices.
  public private(set) var numberIndex = 0
  public private(set) var trouble: Trouble?
  public private(set) var picture = Picture.loading

  public init() {}

  // MARK: loading

  public static func readSet(_ reply: Reply, reference: String) -> Swift.Result<ReviewSet, Problem> {
    reply.body.flatMap { ReviewClient.set(from: .success($0), reference: reference).mapError(Problem.init) }
  }

  /// A frame that is not there is named as such; a refusal keeps its own reason.
  public static func readFrame(_ reply: Reply) -> Swift.Result<Data, Problem> {
    reply.body.flatMap { ReviewClient.frame(from: .success($0)).mapError(Problem.init) }
      .mapError { $0 == .failed ? .noPicture : $0 }
  }

  /// The set is in and its question shows; nothing can be answered until `pictureShown`.
  public func ready(_ set: ReviewSet) -> WatchReview {
    guard !set.boxes.isEmpty || set.count != nil else { return failed(.nothing) }
    var next = WatchReview()
    next.stage = .ready(ReviewState(review: set))
    // The hub kept no picture for this count: none is awaited.
    if set.frame == nil { next.picture = .shown }
    // Answered before: what is left are the objects, or its answer to read when none waits.
    if set.count?.answered != nil, next.nextBox != nil { return next.goingToObjects() }
    return next
  }

  public func failed(_ problem: Problem) -> WatchReview {
    var next = WatchReview()
    next.stage = .problem(problem)
    return next
  }

  public func pictureShown() -> WatchReview {
    var next = self
    next.picture = .shown
    return next
  }

  /// A failure that may pass is the picture's alone; any other is the hub's word on the whole review.
  public func pictureFailed(_ problem: Problem) -> WatchReview {
    guard problem.retries else { return failed(problem) }
    var next = self
    next.picture = .failed(problem)
    return next
  }

  /// The picture alone again after its failure, or nil.
  public func reloadingPicture() -> WatchReview? {
    guard state != nil, case .failed = picture else { return nil }
    var next = self
    next.picture = .loading
    return next
  }

  /// nil once nothing is awaited: what is there was answered by the hub, or failed and waits for its retry.
  public var missing: Missing? {
    switch stage {
    case .loading: return .set
    case .problem: return nil
    case .ready: return picture == .loading ? .picture : nil
    }
  }

  /// Loading again after a problem that may pass, or nil.
  public func reloading() -> WatchReview? {
    guard case .problem(let problem) = stage, problem.retries else { return nil }
    return WatchReview()
  }

  // MARK: reading

  public var state: ReviewState? {
    if case .ready(let state) = stage { return state }
    return nil
  }

  public var box: ReviewBox? { state?.selectedBox }

  public var screen: Screen {
    switch stage {
    case .loading: return .loading
    case .problem(let problem): return .problem(problem)
    case .ready(let state):
      if state.review.count != nil, !pastCount {
        if let standing = state.countStanding() { return .counted(saved: standing.isOwn) }
        return state.asksNumber ? .number : .count
      }
      guard let box = state.selectedBox, Self.isSettled(box.id, in: state) else { return asksOther ? .other : .question }
      if case .saved? = state.results[box.id] { return .done(saved: true) }
      return .done(saved: false)
    }
  }

  /// The object has an answer, also when the hub said one stands without saying which.
  private static func isSettled(_ boxID: String, in state: ReviewState) -> Bool {
    if case .already? = state.results[boxID] { return true }
    return state.isAnswered(boxID)
  }

  /// The notified object first, then the others as the hub listed them.
  private var order: [ReviewBox] {
    guard let review = state?.review else { return [] }
    return [review.subject].compactMap { $0 } + review.boxes.filter { $0.id != review.subject?.id }
  }

  /// "1 of 2"; nil for a single object.
  public var position: (index: Int, count: Int)? {
    let order = order
    guard order.count > 1, let index = order.firstIndex(where: { $0.id == box?.id }) else { return nil }
    return (index + 1, order.count)
  }

  /// The next object with no answer yet, in order and round to the start.
  public var nextBox: ReviewBox? {
    let order = order
    guard let state else { return nil }
    // Before the first object, under a count, all of them wait.
    guard let index = order.firstIndex(where: { $0.id == box?.id }) else { return order.first { !Self.isSettled($0.id, in: state) } }
    return (order[(index + 1)...] + order[..<index]).first { !Self.isSettled($0.id, in: state) }
  }

  /// The answer just sent stands at the hub and no other object waits for one: there is nothing more to do here. An
  /// answer that was there already, or that somebody else gave first, is not complete: it is there to be read.
  public var isComplete: Bool {
    guard case .done = screen else { return false }
    return state?.fullySaved == true && nextBox == nil
  }

  /// After the hub's answer: an object just saved gives way to the next one that waits. An answer that was there already, or
  /// that somebody else gave first, stays to be read, with the button that goes on.
  public func goingOn() -> WatchReview {
    guard case .done(saved: true) = screen, nextBox != nil else { return self }
    return next()
  }

  /// The hub took the answer just sent, whichever question it was about.
  public var tookAnswer: Bool { screen == .done(saved: true) || screen == .counted(saved: true) }

  /// The object's answers as the screen lists them: right, nothing there, the other objects behind one button, an
  /// imprecise box, then anything this build does not know.
  ///
  /// With labels: the current one first (a tap on it confirms), the others in the hub's order with the other animals behind
  /// one button, and an imprecise box while the hub still lists that answer.
  public var options: [Option] {
    guard let ids = box?.answers.map(\.id) else { return [] }
    if let box, let current = box.currentLabel {
      let others = box.firstLabels.compactMap { entry -> Option? in
        switch entry {
        case .label(let label): return label.isCurrent ? nil : .answer(label.id)
        case .otherAnimals: return .other
        }
      }
      return [.answer(current.id)] + others + ids.filter { $0 == ReviewAnswerID.boxOff }.map(Option.answer)
    }
    let known = ["correct", "wrong", "box-off"]
    var options = ids.filter { $0 == "correct" }.map(Option.answer) + ids.filter { $0 == "wrong" }.map(Option.answer)
    if !objects.isEmpty { options.append(.other) }
    options += ids.filter { $0 == "box-off" }.map(Option.answer)
    return options + ids.filter { !known.contains($0) && !$0.hasPrefix(Self.objectPrefix) }.map(Option.answer)
  }

  /// The answers behind that button: those that name another object, or the other animals.
  public var objects: [String] {
    if let box, box.hasLabels { return box.otherAnimals.map(\.id) }
    return box?.answers.map(\.id).filter { $0.hasPrefix(Self.objectPrefix) } ?? []
  }

  /// The class an "it is something else" answer names.
  static func objectClass(of answerID: String) -> String? {
    answerID.hasPrefix(objectPrefix) ? String(answerID.dropFirst(objectPrefix.count)) : nil
  }

  public var isSending: Bool { state?.sending ?? false }

  /// An answer is about what is in the picture: without it none is taken, nor while another is on its way.
  public var canAnswer: Bool { picture == .shown && !isSending }

  /// The answer on its way, for the button that shows it.
  public var sendingAnswer: String? { isSending ? heldAnswer : nil }

  private var heldAnswer: String? { box.flatMap { state?.choices[$0.id] } }

  // MARK: changes

  public func choosingOther() -> WatchReview {
    guard screen == .question, canAnswer, !objects.isEmpty else { return self }
    var next = self
    next.asksOther = true
    return next
  }

  public func leavingOther() -> WatchReview {
    guard !isSending else { return self }
    var next = self
    next.asksOther = false
    return next
  }

  /// The one tap: what to POST with the state that says so. nil while a send runs (a double tap) and for an object that
  /// has its answer.
  public func answering(_ answerID: String) -> Send? {
    guard picture == .shown, let state, let box, !Self.isSettled(box.id, in: state), let started = state.answering(answerID) else { return nil }
    var next = self
    next.stage = .ready(started.state)
    next.trouble = nil
    return (next, started.answers, nil)
  }

  /// The same answer again after a send that did not arrive. The first answer stands at the hub, so a repeat is safe.
  public func resending() -> Send? {
    if screen == .count || screen == .number { return trouble == nil ? nil : begun(state?.beginningSend()) }
    guard trouble == .unreachable || trouble == .notSent else { return nil }
    return heldAnswer.flatMap { answering($0) }
  }

  public func finishing(_ reply: Reply) -> WatchReview {
    guard let state, state.sending else { return self }
    if case .failure(let problem) = reply.body, !problem.retries { return failed(problem) }
    let finished = state.finishing(Self.outcome(reply))
    guard let boxID = state.selectedBoxID else { return countFinished(finished, reply) }
    var next = self
    next.stage = .ready(finished)
    next.asksOther = false
    if case .refused(let text)? = finished.results[boxID] {
      next.trouble = .refused(text)
    } else if finished.notSent {
      next.trouble = reply == .unreachable ? .unreachable : .notSent
    }
    return next
  }

  /// The next object with no answer, or the same value when none is left.
  public func next() -> WatchReview {
    guard let state, !state.sending, let target = nextBox else { return self }
    var next = self
    next.pastCount = true
    next.stage = .ready(state.selecting(target.id))
    next.asksOther = false
    next.trouble = nil
    return next
  }

  // MARK: the count

  /// What to POST, with the value that says it is on its way.
  public typealias Send = (review: WatchReview, answers: [ReviewAnswerChoice], count: ReviewCountAnswer?)

  public var count: ReviewCount? { state?.review.count }

  /// "Right": one tap that sends.
  public func confirmingCount() -> Send? {
    guard screen == .count, canAnswer else { return nil }
    return begun(state?.confirmingCount())
  }

  /// "Wrong": the number is asked, starting at the counted one.
  public func disputingCount() -> WatchReview {
    guard screen == .count, canAnswer, let state, let choices = count?.choices else { return self }
    var next = self
    next.stage = .ready(state.disputingCount())
    next.numberIndex = choices.firstIndex(where: \.isCounted) ?? 0
    next.trouble = nil
    return next
  }

  public func leavingNumber() -> WatchReview {
    guard screen == .number, let state, !state.sending else { return self }
    var next = self
    next.stage = .ready(state.disputingCount())
    next.trouble = nil
    return next
  }

  /// The crown, or a button beside the number, moved to another choice. The counted one is passed over like any other and
  /// cannot be sent.
  public func turning(to index: Int) -> WatchReview {
    guard screen == .number, let state, !state.sending, let choices = count?.choices, !choices.isEmpty else { return self }
    let index = min(max(index, 0), choices.count - 1)
    guard index != numberIndex else { return self }
    var next = self
    next.numberIndex = index
    // The counted number leaves nothing chosen: the question is asked anew, without an answer.
    let open = state.disputingCount().disputingCount()
    next.stage = .ready(choices[index].isCounted ? open : open.choosingNumber(choices[index].id))
    next.trouble = nil
    return next
  }

  /// Where the crown belongs once it was turned to `value`: a number on its way does not move, so the crown goes back to it.
  public func crown(at value: Double) -> Double { isSending ? Double(numberIndex) : value }

  public var numberText: String { count.flatMap { $0.choices.indices.contains(numberIndex) ? $0.choices[numberIndex].text : nil } ?? "" }

  public var canReport: Bool { state?.number != nil && !isSending }

  public func reportingCount() -> Send? {
    guard screen == .number, canReport else { return nil }
    return begun(state?.beginningSend())
  }

  private func begun(_ started: (state: ReviewState, answers: [ReviewAnswerChoice], count: ReviewCountAnswer?)?) -> Send? {
    guard let started else { return nil }
    var next = self
    next.stage = .ready(started.state)
    next.trouble = nil
    return (next, started.answers, started.count)
  }

  private func countFinished(_ finished: ReviewState, _ reply: Reply) -> WatchReview {
    if finished.ended == .expired { return failed(.expired) }
    var next = self
    next.stage = .ready(finished)
    guard finished.countStanding() == nil else { return next }
    // The hub takes no answer to this question: the objects are what is left, if there are any.
    guard finished.asksCount else { return next.nextBox == nil ? failed(.nothing) : next.goingToObjects() }
    if case .response = reply { next.trouble = .refused(finished.countNote()) } else { next.trouble = reply == .unreachable ? .unreachable : .notSent }
    return next
  }

  private func goingToObjects() -> WatchReview {
    var next = next()
    next.pastCount = true
    return next
  }

  private static func outcome(_ reply: Reply) -> ReviewSendOutcome {
    guard case .response(let status, let data) = reply else { return .notSent }
    return ReviewClient.outcome(from: ReviewClient.body(of: LiveGrant.Response(status: status, body: data)))
  }
}
