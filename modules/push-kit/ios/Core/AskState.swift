import Foundation

/// Where a person is in an answer block (planning#1504): one step at a time, one answer per step and no change after it,
/// the marking in place, then the end with the title of the score and the words. A value: every change answers a new
/// state. Every text it hands the view is the hub's, as received.
public struct AskState: Equatable, Sendable {
  /// How one choice is drawn.
  public enum Mark: Equatable, Sendable {
    /// Not answered yet: every choice can be tapped.
    case idle
    /// The one chosen, and it is the right one.
    case right
    /// The one chosen, and it is not the right one.
    case wrong
    /// The one chosen in a step that has no right or wrong.
    case plain
    /// The right one, shown because another was chosen.
    case answer
    /// Another choice of an answered step.
    case dimmed
  }

  public struct Choice: Equatable, Sendable, Identifiable {
    public let id: String
    public let text: String
    public let mark: Mark
  }

  public struct Step: Equatable, Sendable {
    public let id: String
    public let prompt: String
    public let subject: String
    public let progress: String?
    public let choices: [Choice]
    public let isAnswered: Bool
    /// The step's reveal. The view holds its room from the start and shows it once `isAnswered`, so nothing moves.
    public let reveal: String?
    /// The label of the way on: the hub's `next`, or its `finish` on the last step.
    public let advanceLabel: String
  }

  /// One line of the end: what was asked, the answer that goes with it, and how the person did.
  public struct Row: Equatable, Sendable, Identifiable {
    public let id: String
    public let subject: String
    /// The right choice's text; in a step without one, the chosen text.
    public let answer: String
    /// `.right`, `.wrong` or `.plain`.
    public let mark: Mark
  }

  public struct End: Equatable, Sendable {
    public let title: String
    public let rows: [Row]
    public let openLabel: String?
  }

  public enum Phase: Equatable, Sendable {
    case step(Step)
    case end(End)
  }

  /// One answer the person gave: what is queued and posted.
  public struct Made: Equatable, Sendable {
    public let step: String
    public let choice: String
    public init(step: String, choice: String) {
      self.step = step
      self.choice = choice
    }
  }

  public let block: AskBlock
  /// The answer of each answered step, by step id.
  private var chosen: [String: String] = [:]
  private var index = 0
  private var ended = false
  /// The person answered or moved on here: a state that arrives later never moves them.
  private var touched = false

  public init(block: AskBlock) { self.block = block }

  private var current: AskStep? { !ended && block.steps.indices.contains(index) ? block.steps[index] : nil }

  /// How many answered steps have the right choice.
  public var rightCount: Int { block.steps.filter { $0.correct != nil && chosen[$0.id] == $0.correct }.count }

  public var phase: Phase {
    guard let step = current else { return .end(end) }
    let picked = chosen[step.id]
    let choices = step.choices.map { Choice(id: $0.id, text: $0.text, mark: Self.mark(of: $0.id, picked: picked, correct: step.correct)) }
    return .step(
      Step(
        id: step.id, prompt: step.prompt, subject: step.subject, progress: step.progress, choices: choices,
        isAnswered: picked != nil, reveal: step.reveal,
        advanceLabel: index == block.steps.count - 1 ? block.finishLabel : block.nextLabel))
  }

  private static func mark(of id: String, picked: String?, correct: String?) -> Mark {
    guard let picked else { return .idle }
    if id == picked { return correct.map { $0 == id ? .right : .wrong } ?? .plain }
    return id == correct ? .answer : .dimmed
  }

  private var end: End {
    let rows: [Row] = block.steps.compactMap { step in
      guard let picked = chosen[step.id] else { return nil }
      let shown = step.choices.first { $0.id == (step.correct ?? picked) }?.text ?? ""
      let mark: Mark = step.correct.map { $0 == picked ? .right : .wrong } ?? .plain
      return Row(id: step.id, subject: step.subject, answer: shown, mark: mark)
    }
    let titles = block.endTitles
    // The decoder holds `titles` to one per score; the bound here is for a block built another way.
    let title = titles.isEmpty ? "" : titles[min(block.isScored ? rightCount : 0, titles.count - 1)]
    return End(title: title, rows: rows, openLabel: block.openLabel)
  }

  // MARK: changes

  /// The person tapped a choice of the step on screen. The answer comes back only the first time: a step that is
  /// answered, the end, and a choice the step does not have change nothing and send nothing.
  public func choosing(_ choice: String) -> (state: AskState, answer: Made?) {
    guard let step = current, chosen[step.id] == nil, step.choices.contains(where: { $0.id == choice }) else {
      return (self, nil)
    }
    var next = self
    next.chosen[step.id] = choice
    next.touched = true
    return (next, Made(step: step.id, choice: choice))
  }

  /// The way on, once the step on screen is answered: the next step, or the end after the last.
  public func advancing() -> AskState {
    guard let step = current, chosen[step.id] != nil else { return self }
    var next = self
    next.touched = true
    if index + 1 < block.steps.count { next.index = index + 1 } else { next.ended = true }
    return next
  }

  /// Answers that already stand (the hub's state, or what this phone still holds unsent): each known one replaces the
  /// local answer of its step. A person who has not touched the block opens on the first step not yet answered, or on the
  /// end when none is left; one who has stays where they are.
  public func restoring(_ answers: [Made]) -> AskState {
    var next = self
    for answer in answers {
      guard let step = block.steps.first(where: { $0.id == answer.step }), step.choices.contains(where: { $0.id == answer.choice })
      else { continue }
      next.chosen[step.id] = answer.choice
    }
    guard !touched else { return next }
    if let open = block.steps.firstIndex(where: { next.chosen[$0.id] == nil }) {
      next.index = open
      next.ended = false
    } else {
      next.ended = true
    }
    return next
  }

  /// The hub answered `already` for a step: the choice that stands there is the one shown, in place.
  public func standing(step: String, choice: String) -> AskState {
    guard let found = block.steps.first(where: { $0.id == step }), found.choices.contains(where: { $0.id == choice }),
      chosen[step] != choice
    else { return self }
    var next = self
    next.chosen[step] = choice
    return next
  }
}
