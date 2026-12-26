import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The area an app describes in its own notification (planning#1502), on the watch (planning#1550): what an answer of
/// `content/<dlv>` means here, when it is asked again, and what the notification's own text does beside it. The tree, its
/// data and the pages are the phone's (`NotificationContent`, `ListPages`); the views only draw what this says.
public enum WatchContent {
  /// Like the review: on the live plane a 401 `scope` would read as "unpaired" and drop the watch's credential.
  public static let plane = WatchBearerPlane.controls

  /// A content to draw, or why there is none. A content that asks a question is one the watch leaves to the phone: the
  /// notification's own text carries the question's word.
  public static func outcome(of reply: WatchReview.Reply) -> Swift.Result<NotificationContent, ContentRefusal> {
    switch reply {
    case .unpaired: return .failure(.noCredentials)
    case .unreachable: return .failure(.unavailable)
    case .oversize: return .failure(.tooLarge)
    case .response(let status, let body):
      return NotificationContentClient.outcome(for: LiveGrant.Response(status: status, body: body))
        .flatMap { $0.ask == nil ? .success($0) : .failure(.askOnPhone) }
    }
  }

  /// The seconds to wait before asking a busy hub (503) again, by how many times it was asked; nil is the end.
  public static func retryDelay(after reply: WatchReview.Reply, attempt: Int) -> TimeInterval? {
    guard case .response(status: 503, _) = reply, retryDelays.indices.contains(attempt - 1) else { return nil }
    return retryDelays[attempt - 1]
  }

  private static let retryDelays: [TimeInterval] = [1, 3]

  // MARK: The notification's text

  /// The notification's own text as shown. `isSummary` is its first line over a drawn content; `opens` says a tap shows the
  /// rest, which nothing else on the page would.
  public struct BodyText: Equatable, Sendable {
    public let text: String
    public let isSummary: Bool
    public let opens: Bool
    public init(text: String, isSummary: Bool = false, opens: Bool = false) {
      self.text = text
      self.isSummary = isSummary
      self.opens = opens
    }
  }

  /// Until a content is drawn, what the view shows without one (`asBefore`), so a read that ends in nothing moves nothing.
  /// Over a drawn content, the first line that says something, whole: the tree need not repeat the text, so a page that
  /// `offersRest` can open it. The long look does not; its "Open notification" leads to that page. A text that only
  /// `repeats` the content is not shown over it at all.
  public static func text(
    whole: String, asBefore: String, phase: NotificationContentLoad.Phase, offersRest: Bool, opened: Bool = false,
    repeats: Bool = false
  ) -> BodyText {
    guard case .shown = phase else { return BodyText(text: asBefore) }
    guard !repeats else { return BodyText(text: "", isSummary: true) }
    let lines = whole.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    guard let first = lines.first else { return BodyText(text: "", isSummary: true) }
    guard offersRest, lines.count > 1 else { return BodyText(text: first, isSummary: true) }
    return opened ? BodyText(text: whole, isSummary: true) : BodyText(text: first, isSummary: true, opens: true)
  }

  // MARK: How it is drawn

  /// The tree without the padding of its root, which is the inner margin of the phone's card: the watch draws no card.
  public static func edgeToEdge(_ draw: WidgetDraw) -> WidgetDraw {
    guard case .stack(let axis, let space, let align, var box, let children) = draw else { return draw }
    box.pad = .none
    box.padX = nil
    return .stack(axis: axis, space: space, align: align, box: box, children: children)
  }

  /// The fewest lines a text of the tree may take before it is cut: a name wraps rather than vanish on so narrow a screen. Nil
  /// is no limit, over the tree's own too: when the notification's text only `repeats` the content it is not shown, so what a
  /// row cut would be nowhere (planning#1607). The hub measured the rows at the phone's width.
  public static func textLines(repeats: Bool) -> Int? { repeats ? nil : 2 }

  /// The engine's point sizes are the phone's; this brings them to the watch's own (a 14 pt name to about 12.6).
  public static let baseScale: Double = 0.9
  /// Past it the arrows leave the pager's range no room to be read on the narrowest watch.
  public static let maxScale: Double = 1.1

  /// The scale at a text size, by the points of the system's body text there (16 at the default one).
  public static func scale(bodyPoints: Double) -> Double {
    guard bodyPoints.isFinite else { return baseScale }
    return min(max(baseScale * bodyPoints / 16, baseScale), maxScale)
  }
}
