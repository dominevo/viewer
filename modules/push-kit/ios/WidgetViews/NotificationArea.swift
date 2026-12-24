import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif

// What the notification's area shares between the phone (`NotificationContentView`) and the watch (`WatchContentView`): the
// page each list is on, and the layout that zooms the engine's fixed point scale to the user's text size.

/// The page each paged list of the notification is on (planning#1550). Owned by whoever outlives the drawn area, so a
/// layout pass, a new text size or the same content read again leaves the reader on the page they were on.
@MainActor
final class NotificationPages: ObservableObject {
  @Published private(set) var book = ListPageBook()

  func turn(_ list: DrawPages, by step: Int) { book.turn(list.key, by: step, in: list.pages) }

  /// The notification was closed: the next opening starts at the first page.
  func reset() { book = ListPageBook() }
}

/// The tree laid out at the notification's width over `scale` and zoomed by it: the engine's fixed point scale does not
/// follow the user's text size, so the text and the room around it grow together by this one factor. It reports the height
/// the zoomed tree needs; the cap is the caller's (`NotificationContentFitter` picked `scale` so the whole tree fits it).
@available(iOS 16.0, *)
struct ScaledBlock: Layout {
  let scale: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let child = subviews.first else { return .zero }
    let width = CGFloat(NotificationContentLimits.layoutWidth(proposal.width.map(Double.init)))
    let natural = child.sizeThatFits(ProposedViewSize(width: width / scale, height: nil)).height
    return CGSize(width: width, height: natural.isFinite && natural > 0 ? natural * scale : 0)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let width = CGFloat(NotificationContentLimits.layoutWidth(Double(bounds.width)))
    subviews.first?.place(at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: width / scale, height: nil))
  }
}
