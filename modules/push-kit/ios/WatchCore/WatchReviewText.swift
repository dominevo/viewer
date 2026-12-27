import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The watch review's words, from the app's locale files through `NativeText`. The answers every hub offers have short
/// words of our own, sized for the wrist; an answer this build does not know, and a refusal, keep the hub's wording.
public enum WatchReviewText {
  public enum Label: String { case done, retry, whichObject, loading, back, pictureFirst }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch label {
    case .done: return own("done", preferredLanguages)
    case .whichObject: return own("whichObject", preferredLanguages)
    case .pictureFirst: return own("pictureFirst", preferredLanguages)
    case .retry: return ReviewText.text(.retry, preferredLanguages: preferredLanguages)
    case .loading: return WatchText.text(.loading, preferredLanguages: preferredLanguages)
    case .back: return NativeText.text("watch.live.back", preferredLanguages: preferredLanguages)
    }
  }

  private static func own(_ key: String, _ languages: [String], _ values: [String: String] = [:]) -> String {
    NativeText.text("watch.review.\(key)", values, preferredLanguages: languages)
  }

  /// The object's name, as the phone says it.
  public static func name(of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    ReviewText.name(of: box, preferredLanguages: preferredLanguages)
  }

  public static func score(of box: ReviewBox) -> String? { ReviewText.percent(box.score).map { "\($0)%" } }

  public static func position(_ index: Int, of count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    own("position", preferredLanguages, ["index": String(index), "count": String(count)])
  }

  /// An answer as its button says it: a label in its own word.
  public static func answer(_ id: String, of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    box.label(id: id)?.text ?? known(id, preferredLanguages) ?? box.text(ofAnswer: id) ?? ReviewText.text(.already, preferredLanguages: preferredLanguages)
  }

  private static func known(_ id: String, _ languages: [String]) -> String? {
    switch id {
    case "correct": return own("correct", languages)
    case "wrong": return own("nothingThere", languages)
    case "box-off": return own("boxOff", languages)
    default: return WatchReview.objectClass(of: id).map { own("itIs", languages, ["name": ReviewText.className($0, preferredLanguages: languages)]) }
    }
  }

  /// The catalog icon of a label's button; nil without labels.
  public static func icon(of option: WatchReview.Option, box: ReviewBox) -> String? {
    switch option {
    case .answer(let id): return box.label(id: id)?.icon
    case .other: return box.hasLabels ? ReviewLabelIcon.otherAnimal : nil
    }
  }

  /// The words over the list behind "Something else" or "Another animal".
  public static func objectsTitle(of box: ReviewBox?, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    box?.hasLabels == true
      ? ReviewText.text(.anotherAnimal, preferredLanguages: preferredLanguages) : text(.whichObject, preferredLanguages: preferredLanguages)
  }

  /// The object an "it is something else" answer names, for the list of objects.
  public static func object(_ answerID: String, of box: ReviewBox? = nil, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    box?.label(id: answerID)?.text
      ?? WatchReview.objectClass(of: answerID).map { ReviewText.className($0, preferredLanguages: preferredLanguages) } ?? answerID
  }

  public static func title(of option: WatchReview.Option, box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages)
    -> String
  {
    switch option {
    case .other: return ReviewText.text(box.hasLabels ? .anotherAnimal : .more, preferredLanguages: preferredLanguages)
    case .answer(let id): return answer(id, of: box, preferredLanguages: preferredLanguages)
    }
  }

  public static func doneTitle(saved: Bool, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    ReviewText.text(saved ? .saved : .already, preferredLanguages: preferredLanguages)
  }

  /// "Person · Correct": the object with the answer that stands, or the object alone when the hub did not say which.
  public static func doneLine(_ review: WatchReview, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    guard let box = review.box else { return "" }
    let name = name(of: box, preferredLanguages: preferredLanguages)
    guard let standing = review.state?.answered(box.id), let words = words(standing, of: box, preferredLanguages)
    else { return name }
    return own("chosen", preferredLanguages, ["name": name, "answer": words])
  }

  /// "Correct", "It is: Deer": the short words, with the label's own word where the answer names one. An answer that says two
  /// things keeps the hub's text.
  private static func words(_ standing: ReviewAnswered, of box: ReviewBox, _ languages: [String]) -> String? {
    if standing.boxOff, let text = standing.text { return text }
    if let label = box.label(id: standing.answerID), WatchReview.objectClass(of: label.id) != nil {
      return own("itIs", languages, ["name": label.text])
    }
    return known(standing.answerID, languages) ?? standing.text
  }

  /// "Counted 2. Is it right?": the hub's own question is a line too long for the wrist.
  public static func countQuestion(_ counted: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    own(counted == 1 ? "count.questionOne" : "count.questionMany", preferredLanguages, ["count": String(counted)])
  }

  public static func countedNumber(_ counted: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    own("count.counted", preferredLanguages, ["count": String(counted)])
  }

  public enum CountLabel: String { case crown, report, fewer, more, zoneStays }

  public static func count(_ label: CountLabel, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    own("count.\(label.rawValue)", preferredLanguages)
  }

  /// The answer that stands in the hub's words; under a report, that it changes nothing about the zone.
  public static func countDone(_ review: WatchReview, preferredLanguages: [String] = Locale.preferredLanguages) -> (title: String, line: String?) {
    guard let standing = review.state?.countStanding(preferredLanguages: preferredLanguages) else { return ("", nil) }
    return (standing.title, standing.isRight == true ? standing.note : count(.zoneStays, preferredLanguages: preferredLanguages))
  }

  public static func next(_ box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    own("next", preferredLanguages, ["name": name(of: box, preferredLanguages: preferredLanguages)])
  }

  public static func problem(_ problem: WatchReview.Problem, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch problem {
    case .expired: return ReviewText.text(.expired, preferredLanguages: preferredLanguages)
    case .unpaired: return WatchText.text(.pairWatch, preferredLanguages: preferredLanguages)
    case .unreachable: return WatchText.text(.homeUnreachable, preferredLanguages: preferredLanguages)
    case .credential: return own("credentialRefused", preferredLanguages)
    case .noAccess: return own("noAccess", preferredLanguages)
    case .cameraGone: return own("cameraGone", preferredLanguages)
    case .cameraDisabled: return own("cameraDisabled", preferredLanguages)
    case .noPicture: return own("noPicture", preferredLanguages)
    case .failed: return own("notLoaded", preferredLanguages)
    case .nothing: return own("nothing", preferredLanguages)
    }
  }

  public static func trouble(_ trouble: WatchReview.Trouble, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch trouble {
    case .unreachable: return own("notSentUnreachable", preferredLanguages)
    case .notSent: return own("notSent", preferredLanguages)
    case .refused(let hubText): return hubText ?? ReviewText.text(.refused, preferredLanguages: preferredLanguages)
    }
  }
}
