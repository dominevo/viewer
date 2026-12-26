import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(WatchCore)
  import WatchCore
#endif
#if canImport(WidgetViews)
  // The render harness compiles this file as its own module; the watch app compiles it next to `WidgetViews`.
  @testable import WidgetViews
#endif

/// The notification's own text beside its content: whole, never cut. When more of it is left, the text ends in "…" and is
/// the button that shows the rest in place.
struct WatchBodyText: View {
  let text: WatchContent.BodyText
  let muted: Color
  let open: () -> Void

  var body: some View {
    if text.opens {
      Button(action: open) { label(text.text + " …").contentShape(Rectangle()) }
        .buttonStyle(.plain)
        .accessibilityLabel(text.text)
        .accessibilityHint(WatchText.text(.showFullText))
    } else if !text.text.isEmpty {
      label(text.text)
    }
  }

  private func label(_ value: String) -> some View {
    Text(value).font(.footnote).foregroundStyle(text.isSummary ? muted : Color.primary)
      .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
  }
}

/// The area an app describes in its own notification, on the watch (planning#1550): the tree the phone draws, painted by the
/// same engine view, with no card and no height limit, because the long look and the page scroll. As on the phone it is made
/// with no `action` and no `landing`: a tap turns a page of a list and does nothing else.
struct WatchContentView: View {
  let draw: WidgetDraw
  @ObservedObject var pages: NotificationPages
  /// The notification's text is hidden because it only repeats this content: then no row is cut.
  var repeats = false
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let scale = CGFloat(WatchContent.scale(bodyPoints: Self.bodyPoints(typeSize)))
    ScaledBlock(scale: scale) {
      WidgetDrawView(
        draw: WatchContent.edgeToEdge(draw), pageBook: pages.book, turnPage: { pages.turn($0, by: $1) },
        leastLines: WatchContent.textLines(repeats: repeats), keepsWords: true
      )
      .fixedSize(horizontal: false, vertical: true)
      .scaleEffect(scale, anchor: .topLeading)
    }
  }

  /// watchOS's body text at each text size (the larger watches start at `xLarge`).
  private static func bodyPoints(_ size: DynamicTypeSize) -> Double {
    switch size {
    case .xSmall: return 14
    case .small: return 15
    case .medium, .large: return 16
    case .xLarge: return 17
    case .xxLarge: return 18
    case .xxxLarge: return 19
    case .accessibility1: return 21
    case .accessibility2: return 24
    case .accessibility3, .accessibility4, .accessibility5: return 27
    @unknown default: return 16
    }
  }
}
