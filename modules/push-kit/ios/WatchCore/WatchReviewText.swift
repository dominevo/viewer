import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The watch review's words, from the app's locale files through `NativeText`. The answers every hub offers have short
/// words of our own, sized for the wrist; an answer this build does not know, and a refusal, keep the hub's wording.
public enum WatchReviewText {
  public enum Label: String { case done, retry, whichObject, loading, back }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    switch label {
    case .done: return own("done", preferredLanguages)
    case .whichObject: return own("whichObject", preferredLanguages)
    case .retry: return ReviewText.text(.retry, preferredLanguages: preferredLanguages)
    case .loading: return WatchText.text(.loading, preferredLanguages: preferredLanguages)
    case .back: return NativeText.text("watch.live.back", preferredLanguages: preferredLanguages)
    }
  }

  private static func own(_ key: String, _ languages: [String], _ values: [String: String] = [:]) -> String {
    NativeText.text("watch.review.\(key)", values, preferredLanguages: languages)
  }

  /// A class in the reader's language; one the app has no word for keeps the hub's.
  private static func className(_ raw: String, _ languages: [String]) -> String {
    let key = "eventKind.\(raw)"
    let found = NativeText.text(key, preferredLanguages: languages)
    return found == key ? raw : found
  }

  /// "Person", or the hub's label (a name, a plate) as received.
  public static func name(of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    box.label ?? className(box.className, preferredLanguages)
  }

  public static func score(of box: ReviewBox) -> String? { ReviewText.percent(box.score).map { "\($0)%" } }

  public static func position(_ index: Int, of count: Int, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    own("position", preferredLanguages, ["index": String(index), "count": String(count)])
  }

  /// An answer as its button and the done line say it.
  public static func answer(_ id: String, of box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    known(id, preferredLanguages) ?? box.text(ofAnswer: id) ?? ReviewText.text(.already, preferredLanguages: preferredLanguages)
  }

  private static func known(_ id: String, _ languages: [String]) -> String? {
    switch id {
    case "correct": return own("correct", languages)
    case "wrong": return own("nothingThere", languages)
    case "box-off": return own("boxOff", languages)
    default: return WatchReview.objectClass(of: id).map { own("itIs", languages, ["name": className($0, languages)]) }
    }
  }

  /// The object an "it is something else" answer names, for the list of objects.
  public static func object(_ answerID: String, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    WatchReview.objectClass(of: answerID).map { className($0, preferredLanguages) } ?? answerID
  }

  public static func title(of option: WatchReview.Option, box: ReviewBox, preferredLanguages: [String] = Locale.preferredLanguages)
    -> String
  {
    switch option {
    case .other: return ReviewText.text(.more, preferredLanguages: preferredLanguages)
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
    guard let standing = review.state?.answered(box.id), let words = known(standing.answerID, preferredLanguages) ?? standing.text
    else { return name }
    return own("chosen", preferredLanguages, ["name": name, "answer": words])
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
