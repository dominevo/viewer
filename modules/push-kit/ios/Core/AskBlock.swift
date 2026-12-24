import Foundation

// The answer block of an expanded notification (planning#1504): the optional `ask` beside `tree` and `data` in the
// `content/<dlv>` answer. It is a typed block, not tree nodes: the tree only draws, and a question needs state. Every
// text in it was written and localised by the addon that raised the notification; nothing here composes a sentence.
// The block decides nothing but the person's own answer: it must never unlock, confirm or authorise anything.

public struct AskChoice: Equatable, Sendable {
  public let id: String
  public let text: String
}

public struct AskStep: Equatable, Sendable {
  public let id: String
  /// The question ("What does it mean?").
  public let prompt: String
  /// What is asked about: a word, or a sentence with a gap.
  public let subject: String
  /// "1 of 3", written by the addon.
  public let progress: String?
  public let choices: [AskChoice]
  /// The id of the right choice; nil for a choice with no right or wrong.
  public let correct: String?
  /// Shown once the step is answered (the full sentence of a gap).
  public let reveal: String?
}

public struct AskBlock: Equatable, Sendable {
  public let steps: [AskStep]
  public let nextLabel: String
  public let finishLabel: String
  /// One per possible score (`steps.count + 1`), or a single one when no step has a right choice.
  public let endTitles: [String]
  /// The label of the button that opens the notification's own target; the block adds no destination of its own.
  public let openLabel: String?

  /// At least one step has a right choice: the end is a score.
  public var isScored: Bool { steps.contains { $0.correct != nil } }
}

/// The bounds of a block, as the hub judges them. A length is counted in UTF-16 units, as the hub's judge counts it.
public enum AskLimits {
  public static let steps = 1...10
  public static let choices = 2...4
  public static let stepID = 64
  public static let choiceID = 16
  public static let prompt = 80
  public static let subject = 200
  public static let progress = 24
  public static let choiceText = 60
  public static let reveal = 200
  public static let label = 24
  public static let endTitle = 80
  public static let openLabel = 40

  private static let stepIDCharacters = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:|-")

  /// `^[A-Za-z0-9._:|-]{1,64}$`.
  public static func isStepID(_ value: String) -> Bool {
    !value.isEmpty && value.utf16.count <= stepID && value.unicodeScalars.allSatisfy(stepIDCharacters.contains)
  }

  public static func isChoiceID(_ value: String) -> Bool { !value.isEmpty && value.utf16.count <= choiceID }
}

/// Reads `ask` strictly: a key the contract does not have, a value of another type, a length over its limit, an empty
/// or blank text, a duplicate
/// id, a `correct` that is not one of the choices or a wrong number of end titles is no block at all. The caller then
/// refuses the whole content (`bad-ask`), so the notification shows title and text rather than half a question.
public enum AskBlockWire {
  public static let kind = "pick-one"

  public static func decode(_ raw: Any) -> AskBlock? {
    guard let object = strict(raw, required: ["kind", "steps", "labels", "end"]), string(object["kind"]) == kind,
      let rawSteps = object["steps"] as? [Any], AskLimits.steps.contains(rawSteps.count),
      let labels = strict(object["labels"], required: ["next", "finish"]),
      let next = words(labels["next"], AskLimits.label), let finish = words(labels["finish"], AskLimits.label),
      let end = strict(object["end"], required: ["titles"], optional: ["open"]),
      let rawTitles = end["titles"] as? [Any]
    else { return nil }
    let steps = rawSteps.compactMap(step)
    guard steps.count == rawSteps.count, Set(steps.map(\.id)).count == steps.count else { return nil }
    let titles = rawTitles.compactMap { words($0, AskLimits.endTitle) }
    let scored = steps.contains { $0.correct != nil }
    guard titles.count == rawTitles.count, titles.count == (scored ? steps.count + 1 : 1) else { return nil }
    guard let open = optional(end["open"], AskLimits.openLabel) else { return nil }
    return AskBlock(steps: steps, nextLabel: next, finishLabel: finish, endTitles: titles, openLabel: open.value)
  }

  private static func step(_ raw: Any) -> AskStep? {
    guard
      let object = strict(raw, required: ["id", "prompt", "subject", "choices"], optional: ["progress", "correct", "reveal"]),
      let id = string(object["id"]), AskLimits.isStepID(id),
      let prompt = words(object["prompt"], AskLimits.prompt), let subject = words(object["subject"], AskLimits.subject),
      let rawChoices = object["choices"] as? [Any], AskLimits.choices.contains(rawChoices.count),
      let progress = optional(object["progress"], AskLimits.progress), let reveal = optional(object["reveal"], AskLimits.reveal),
      let correct = optional(object["correct"], AskLimits.choiceID)
    else { return nil }
    let choices = rawChoices.compactMap(choice)
    guard choices.count == rawChoices.count, Set(choices.map(\.id)).count == choices.count else { return nil }
    if let wanted = correct.value, !choices.contains(where: { $0.id == wanted }) { return nil }
    return AskStep(
      id: id, prompt: prompt, subject: subject, progress: progress.value, choices: choices, correct: correct.value,
      reveal: reveal.value)
  }

  private static func choice(_ raw: Any) -> AskChoice? {
    guard let object = strict(raw, required: ["id", "text"]), let id = string(object["id"]), AskLimits.isChoiceID(id),
      let text = words(object["text"], AskLimits.choiceText)
    else { return nil }
    return AskChoice(id: id, text: text)
  }

  // MARK: values

  /// An object holding every required key and no key outside the two sets.
  private static func strict(_ raw: Any?, required: Set<String>, optional: Set<String> = []) -> [String: Any]? {
    guard let object = raw as? [String: Any], required.isSubset(of: object.keys),
      object.keys.allSatisfy({ required.contains($0) || optional.contains($0) })
    else { return nil }
    return object
  }

  /// A JSON string, and nothing that merely converts to one (a number, a flag).
  private static func string(_ raw: Any?) -> String? {
    guard let raw, !(raw is NSNumber), let value = raw as? String else { return nil }
    return value
  }

  private static func text(_ raw: Any?, _ limit: Int) -> String? {
    guard let value = string(raw), value.utf16.count <= limit else { return nil }
    return value
  }

  /// A text a person must be able to read: within its limit and not empty once the space around it is taken away
  /// (the hub's schema refuses the same). Every text of the block is one: the required ones, and an optional one
  /// that is sent.
  private static func words(_ raw: Any?, _ limit: Int) -> String? {
    guard let value = text(raw, limit), !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return nil }
    return value
  }

  /// An optional value: absent reads as a present answer of nil, present and wrong (null or blank included) as no answer.
  private struct Absentable { let value: String? }

  private static func optional(_ raw: Any?, _ limit: Int) -> Absentable? {
    guard let raw else { return Absentable(value: nil) }
    return words(raw, limit).map { Absentable(value: $0) }
  }
}
