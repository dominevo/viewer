import Foundation

/// The review bar's words, from the app's locale files through `NativeText`. The hub's own wording (an answer's `text`,
/// a refusal's `text`) is never passed through here: it is shown as received.
public enum ReviewText {
  public enum Label: String { case tile, title, more, send, sending, hint, notSent, retry, saved, already, refused, expired, open, close }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    NativeText.text("review.\(label.rawValue)", preferredLanguages: preferredLanguages)
  }

  public static func percent(_ score: Double?) -> String? { score.map { String(Int(($0 * 100).rounded())) } }

  /// "Person 87%", or the name alone when the box has no score.
  public static func summary(of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let score = percent(box.score) else { return box.title }
    return NativeText.text("review.summary", ["name": box.title, "score": score], preferredLanguages: preferredLanguages)
  }

  /// "Send" for one answer, "Send 2 answers" for more.
  public static func sendTitle(count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    count > 1
      ? NativeText.text("review.sendMany", ["count": String(count)], preferredLanguages: preferredLanguages)
      : text(.send, preferredLanguages: preferredLanguages)
  }

  public static func answeredLine(_ answer: ReviewAnswered?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let words = answer?.text else { return text(.already, preferredLanguages: preferredLanguages) }
    return NativeText.text("review.answeredAs", ["answer": words], preferredLanguages: preferredLanguages)
  }

  /// What VoiceOver says for a box on the picture.
  public static func accessibilityLabel(
    of box: ReviewBox, answered: ReviewAnswered?, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    if let answered {
      return NativeText.text(
        "review.boxAnswered", ["name": box.title, "answer": answered.text ?? text(.already, preferredLanguages: preferredLanguages)], preferredLanguages: preferredLanguages)
    }
    guard let score = percent(box.score) else {
      return NativeText.text("review.boxPlain", ["name": box.title], preferredLanguages: preferredLanguages)
    }
    return NativeText.text("review.box", ["name": box.title, "score": score], preferredLanguages: preferredLanguages)
  }

  /// The line under a box that was sent: the hub's refusal text as received, else our own word for the status.
  public static func resultLine(_ result: ReviewBoxResult, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch result {
    case .saved: return text(.saved, preferredLanguages: preferredLanguages)
    case .already(let found): return answeredLine(found, preferredLanguages: preferredLanguages)
    case .refused(let hubText): return hubText ?? text(.refused, preferredLanguages: preferredLanguages)
    }
  }
}
