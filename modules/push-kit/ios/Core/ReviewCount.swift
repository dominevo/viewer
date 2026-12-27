import Foundation

/// The question about a count (planning#1650): "Counted 2 vehicles. Is it right?". An answer is a report and nothing more, the
/// state of the zone never follows from it. Every text is the hub's, in the recipient's language, drawn as received.
public struct ReviewCount: Equatable {
  public struct Choice: Equatable {
    public let id: String
    public let text: String
    /// The number the hub counted: it is shown and cannot be picked.
    public let isCounted: Bool
    public init(id: String, text: String, isCounted: Bool = false) {
      self.id = id
      self.text = text
      self.isCounted = isCounted
    }
  }

  public let counted: Int
  public let question: String
  public let choices: [Choice]
  /// What this person answered before.
  public let answered: ReviewCountAnswered?

  public init(counted: Int, question: String, choices: [Choice], answered: ReviewCountAnswered? = nil) {
    self.counted = counted
    self.question = question
    self.choices = choices
    self.answered = answered
  }

  public func choice(_ id: String) -> Choice? { choices.first { $0.id == id } }
}

/// An answer that stands at the hub.
public struct ReviewCountAnswered: Equatable {
  public let right: Bool
  public let text: String
  public let note: String?
  public init(right: Bool, text: String, note: String? = nil) {
    self.right = right
    self.text = text
    self.note = note
  }
}

/// What goes to the hub.
public enum ReviewCountAnswer: Equatable {
  case right
  /// `actual` is the id of a choice.
  case wrong(actual: String)
}

/// What the hub said about the count of a send.
public enum ReviewCountResult: Equatable {
  case saved(text: String?, ReviewCountAnswered?)
  /// Another answer of this person was there first, and stands.
  case already(text: String?, ReviewCountAnswered?)
  case refused(reason: String?, text: String?)
}

/// The answer that stands, as the card in the question's place says it.
public struct ReviewCountStanding: Equatable {
  public let title: String
  public let note: String?
  /// False when the answer just given is not the one that stands.
  public let isOwn: Bool
  /// Whether it says the count was right; nil when the hub did not say.
  public var isRight: Bool?
}

/// Reads the hub's count, with the same tolerance as the rest of the set. A question nobody could answer reads as none.
enum ReviewCountDecoder {
  static let maxChoices = 16
  private static let maxText = 400

  static func count(_ raw: Any?) -> ReviewCount? {
    guard let object = raw as? [String: Any], let counted = integer(object["counted"]), counted >= 0, let question = text(object["question"])
    else { return nil }
    var seen = Set<String>()
    let choices = ((object["choices"] as? [Any]) ?? []).compactMap(choice).filter { seen.insert($0.id).inserted }.prefix(maxChoices)
    let settled = answered(object["answered"])
    guard settled != nil || choices.contains(where: { !$0.isCounted }) else { return nil }
    return ReviewCount(counted: counted, question: question, choices: Array(choices), answered: settled)
  }

  /// The ids of the objects that were counted. nil means the hub does not know, which is never "none".
  static func boxIDs(_ raw: Any?) -> Set<String>? {
    ((raw as? [String: Any])?["boxIds"] as? [Any]).map { Set($0.compactMap { $0 as? String }) }
  }

  static func result(_ raw: Any?) -> ReviewCountResult? {
    guard let object = raw as? [String: Any] else { return nil }
    let words = text(object["text"])
    switch object["status"] as? String {
    case "saved": return .saved(text: words, answered(object["answered"]))
    case "already": return .already(text: words, answered(object["answered"]))
    case "refused": return .refused(reason: text(object["reason"]), text: words)
    default: return nil
    }
  }

  private static func choice(_ raw: Any) -> ReviewCount.Choice? {
    guard let object = raw as? [String: Any], let id = text(object["id"]), id.count <= ReviewSetDecoder.maxIDLength, let words = text(object["text"])
    else { return nil }
    return ReviewCount.Choice(id: id, text: words, isCounted: (object["counted"] as? Bool) ?? false)
  }

  private static func answered(_ raw: Any?) -> ReviewCountAnswered? {
    guard let object = raw as? [String: Any], let right = object["right"] as? Bool, let words = text(object["text"]) else { return nil }
    return ReviewCountAnswered(right: right, text: words, note: text(object["note"]))
  }

  private static func integer(_ raw: Any?) -> Int? {
    guard let value = raw as? NSNumber, CFGetTypeID(value) != CFBooleanGetTypeID() else { return nil }
    return Int(exactly: value.doubleValue)
  }

  private static func text(_ raw: Any?) -> String? {
    guard let value = (raw as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !value.isEmpty else { return nil }
    return String(value.prefix(maxText))
  }
}

/// The count's part of the review: what was tapped, and what came back.
struct ReviewCountProgress: Equatable {
  enum Draft: Equatable {
    case right
    case wrong(number: String?)
  }

  enum Trouble: Equatable {
    /// Not saved, and the same body can go again. `text` is the hub's own, nil when nothing arrived.
    case retry(text: String?)
    /// The hub takes no answer to this question.
    case closed(text: String?)
  }

  var draft: Draft?
  var trouble: Trouble?
  var result: ReviewCountResult?

  var answer: ReviewCountAnswer? {
    switch draft {
    case .right?: return .right
    case .wrong(let number?)?: return .wrong(actual: number)
    case .wrong(nil)?, nil: return nil
    }
  }

  var retries: Bool { if case .retry? = trouble { return true } else { return false } }
  var isClosed: Bool { if case .closed? = trouble { return true } else { return false } }

  func drafting(_ draft: Draft?) -> ReviewCountProgress { ReviewCountProgress(draft: draft) }

  /// The count of a send came back. nil is a reply that does not mention it: nothing says it was saved.
  func receiving(_ found: ReviewCountResult?) -> ReviewCountProgress {
    switch found {
    case .saved?, .already?: return ReviewCountProgress(result: found)
    case nil: return ReviewCountProgress(draft: draft, trouble: .retry(text: nil))
    case .refused(let reason, let text)?:
      switch reason {
      case "no-count"?: return ReviewCountProgress(trouble: .closed(text: text))
      // The whole review ended, which says so itself (`ReviewState.endNote`).
      case "expired"?: return ReviewCountProgress(draft: draft)
      // The number cannot be taken as it is: it is asked again.
      case "counted-number"?: return ReviewCountProgress(draft: .wrong(number: nil), trouble: .retry(text: text))
      default: return ReviewCountProgress(draft: draft, trouble: .retry(text: text))
      }
    }
  }
}

extension ReviewState {
  // MARK: reading

  /// The answer that stands, just sent or given before; nil while the question is open.
  public func countStanding(preferredLanguages: [String] = Locale.preferredLanguages) -> ReviewCountStanding? {
    switch countProgress.result {
    case .saved(let text, let answered)?:
      return ReviewCountStanding(
        title: answered?.text ?? text ?? ReviewText.text(.saved, preferredLanguages: preferredLanguages), note: answered?.note, isOwn: true, isRight: answered?.right)
    case .already(let text, let answered)?:
      return ReviewCountStanding(
        title: text ?? answered?.text ?? ReviewText.text(.already, preferredLanguages: preferredLanguages), note: answered?.note, isOwn: false, isRight: answered?.right)
    case .refused?, nil: return review.count?.answered.map { ReviewCountStanding(title: $0.text, note: $0.note, isOwn: true, isRight: $0.right) }
    }
  }

  /// The question is there, answered by nobody on this device yet.
  public var asksCount: Bool { review.count != nil && countStanding() == nil && !countProgress.isClosed }

  /// "Wrong" was tapped: the real number is asked.
  public var asksNumber: Bool {
    if asksCount, case .wrong? = countProgress.draft { return true }
    return false
  }

  public var saysRight: Bool { asksCount && countProgress.draft == .right }

  /// The number picked so far.
  public var number: String? {
    if asksNumber, case .wrong(let number)? = countProgress.draft { return number }
    return nil
  }

  /// After a send of the count that failed, only the choice and its retry are there.
  public var showsObjects: Bool { !review.boxes.isEmpty && !(asksCount && countProgress.retries) }

  /// Why the count is not saved; the choice is kept.
  public func countNote(preferredLanguages: [String] = Locale.preferredLanguages) -> String? {
    switch countProgress.trouble {
    case .retry(let text)?: return text ?? ReviewText.count(.notSent, preferredLanguages: preferredLanguages)
    case .closed(let text)?: return text ?? ReviewText.text(.refused, preferredLanguages: preferredLanguages)
    case nil: return nil
    }
  }

  /// Why nothing can be sent any more, in the hub's words when it sent some.
  public func endNote(preferredLanguages: [String] = Locale.preferredLanguages) -> String? {
    if let endText { return endText }
    return ended.map { ReviewText.ended($0, preferredLanguages: preferredLanguages) }
  }

  /// The hub kept no frame for this count: the notification's own picture stands in.
  public var takesStandIn: Bool { review.frame == nil }

  /// What VoiceOver says when a send of the count came back: the answer that stands, or why it is not saved. nil otherwise.
  public func announcement(after previous: ReviewState?, preferredLanguages: [String] = Locale.preferredLanguages) -> String? {
    if let standing = countStanding(preferredLanguages: preferredLanguages), standing != previous?.countStanding(preferredLanguages: preferredLanguages) {
      return [standing.title, standing.note].compactMap { $0 }.joined(separator: ". ")
    }
    guard previous?.sending == true, !sending, sentCount else { return nil }
    return endNote(preferredLanguages: preferredLanguages) ?? countNote(preferredLanguages: preferredLanguages)
  }

  /// Confirming the objects as they are is not what the panel asks first: its button is neutral beside the question.
  public var sendIsQuiet: Bool {
    guard review.count != nil else { return false }
    switch sendAction {
    case .confirm(let corrections, _)?: return corrections == 0
    case .chooseNumber?: return true
    case .sending?: return !asksNumber
    default: return false
    }
  }

  /// Nothing is left to do with the notification. With a count its answer has a card of its own to be read, so a send that
  /// carried it never closes anything, nor does one of the objects while the question is open.
  public var nothingLeft: Bool { fullySaved && (review.count == nil || (!asksCount && !sentCount)) }

  // MARK: changes

  private var takesCount: Bool { asksCount && !sending && ended == nil }

  /// "Right": one tap that sends, and nothing of the objects goes with it.
  public func confirmingCount() -> (state: ReviewState, answers: [ReviewAnswerChoice], count: ReviewCountAnswer?)? {
    guard takesCount else { return nil }
    return with(countProgress.drafting(.right)).beginningSend()
  }

  /// "Wrong": the number is asked, nothing is sent. A second tap takes it back.
  public func disputingCount() -> ReviewState {
    guard takesCount else { return self }
    return with(countProgress.drafting(asksNumber ? nil : .wrong(number: nil)))
  }

  public func choosingNumber(_ id: String) -> ReviewState {
    guard takesCount, asksNumber, let choice = review.count?.choice(id), !choice.isCounted else { return self }
    return with(countProgress.drafting(.wrong(number: id)))
  }
}
