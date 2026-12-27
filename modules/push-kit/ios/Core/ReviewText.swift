import Foundation

/// The review's words, from the app's locale files through `NativeText`. The hub's own wording (an answer's `text`,
/// a refusal's `text`) is never passed through here: it is shown as received.
public enum ReviewText {
  public enum Label: String {
    case tile, title, more, send, sending, notSent, retry, saved, already, refused, expired, credentialRefused, notAllowed
    case whatIsIt, anotherAnimal, allLabels, boxOff, boxOffShort
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("review.\(label.rawValue)", preferredLanguages: preferredLanguages)
  }

  /// The words of the question about a count (planning#1650).
  public enum CountLabel: String { case right, wrong, howMany, objects, chooseNumber, notSent }

  public static func count(_ label: CountLabel, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("review.count.\(label.rawValue)", preferredLanguages: preferredLanguages)
  }

  /// "2 is the counted number", under the numbers.
  public static func countedNumber(_ number: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("review.count.counted", ["count": String(number)], preferredLanguages: preferredLanguages)
  }

  /// "Report: there were 3", "Report: there was 1, and 1 correction".
  public static func reportTitle(number: String, corrections: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let report = NativeText.text(
      number == "1" ? "review.count.reportOne" : "review.count.reportMany", ["count": number], preferredLanguages: preferredLanguages)
    guard corrections > 0 else { return report }
    return NativeText.text(
      corrections == 1 ? "review.count.withCorrection" : "review.count.withCorrections", ["report": report, "count": String(corrections)],
      preferredLanguages: preferredLanguages)
  }

  public static func percent(_ score: Double?) -> String? { score.map { String(Int(($0 * 100).rounded())) } }

  /// "Person" for a class the app has a word for, whether it came as the class or as the finer label ("dog" of an animal);
  /// any other label (a name, a plate) as the hub sent it.
  public static func name(of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let label = box.label, label.lowercased() != box.className.lowercased() else {
      return className(box.className, preferredLanguages: preferredLanguages)
    }
    return className(label, preferredLanguages: preferredLanguages)
  }

  /// A class in the reader's language; one the app has no word for as received. Classes are lower case: "Bear" is a name.
  public static func className(_ raw: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let key = "eventKind.\(raw)"
    let found = NativeText.text(key, preferredLanguages: preferredLanguages)
    return found == key ? raw : found
  }

  /// "Person 87%", or the name alone when the box has no score.
  public static func summary(of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let name = name(of: box, preferredLanguages: preferredLanguages)
    guard let score = percent(box.score) else { return name }
    return NativeText.text("review.summary", ["name": name, "score": score], preferredLanguages: preferredLanguages)
  }

  /// "Send" for one answer, "Send 2 answers" for more.
  public static func sendTitle(count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    count > 1
      ? NativeText.text("review.sendMany", ["count": String(count)], preferredLanguages: preferredLanguages)
      : text(.send, preferredLanguages: preferredLanguages)
  }

  /// "Confirm 2 objects", "Save 1 correction", "Save 1 correction and confirm 1".
  public static func confirmTitle(corrections: Int, confirmed: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let key: String
    switch (corrections, confirmed) {
    case (0, 1): key = "confirmOne"
    case (0, _): key = "confirmMany"
    case (1, 0): key = "saveOne"
    case (_, 0): key = "saveMany"
    case (1, _): key = "saveOneConfirm"
    default: key = "saveManyConfirm"
    }
    return NativeText.text(
      "review.\(key)", ["count": String(corrections == 0 ? confirmed : corrections), "confirmed": String(confirmed)],
      preferredLanguages: preferredLanguages)
  }

  /// "was Dog", under the label that takes its place.
  public static func was(_ name: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("review.was", ["name": name], preferredLanguages: preferredLanguages)
  }

  /// What an answer of this phone says, an imprecise box included: the box's own words, both when it says two things.
  static func answerWords(_ answerID: String, boxOff: Bool, of box: ReviewBox, preferredLanguages: [String]) -> String? {
    let words = box.text(ofAnswer: answerID)
    guard boxOff else { return words }
    let off = box.text(ofAnswer: ReviewAnswerID.boxOff) ?? text(.boxOffShort, preferredLanguages: preferredLanguages)
    guard answerID != ReviewAnswerID.correct, let words else { return off }
    return "\(words), \(off)"
  }

  public static func answeredLine(_ answer: ReviewAnswered?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let words = answer?.text else { return text(.already, preferredLanguages: preferredLanguages) }
    return NativeText.text("review.answeredAs", ["answer": words], preferredLanguages: preferredLanguages)
  }

  /// What VoiceOver says for a box on the picture.
  public static func accessibilityLabel(
    of box: ReviewBox, answered: ReviewAnswered?, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    let name = name(of: box, preferredLanguages: preferredLanguages)
    if let answered {
      return NativeText.text(
        "review.boxAnswered", ["name": name, "answer": answered.text ?? text(.already, preferredLanguages: preferredLanguages)], preferredLanguages: preferredLanguages)
    }
    guard let score = percent(box.score) else {
      return NativeText.text("review.boxPlain", ["name": name], preferredLanguages: preferredLanguages)
    }
    return NativeText.text("review.box", ["name": name, "score": score], preferredLanguages: preferredLanguages)
  }

  /// Why nothing can be sent any more.
  public static func ended(_ end: ReviewEnd, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    text(end == .expired ? .expired : .credentialRefused, preferredLanguages: preferredLanguages)
  }

  /// The line under a box that was sent: the hub's refusal text as received, else our own word for the status.
  public static func resultLine(_ result: ReviewBoxResult, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch result {
    case .saved: return text(.saved, preferredLanguages: preferredLanguages)
    case .already(let found):
      guard let words = found?.text else { return text(.already, preferredLanguages: preferredLanguages) }
      return NativeText.text("review.alreadyAs", ["answer": words], preferredLanguages: preferredLanguages)
    case .refused(let hubText): return hubText ?? text(.refused, preferredLanguages: preferredLanguages)
    }
  }
}
