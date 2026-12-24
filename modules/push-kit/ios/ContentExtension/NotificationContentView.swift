import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(UIKit)
  import UIKit
#endif
#if canImport(AppKit)
  import AppKit
#endif
#if canImport(WidgetViews)
  // The render harness compiles this file as its own module; the extension compiles it next to `WidgetViews`.
  @testable import WidgetViews
#endif

// The area an app describes in its own expanded notification (planning#1502), drawn by the engine the widgets use. The
// tree arrives resolved (`NotificationContent.draw`); this file only paints it. Nothing in it acts on the hub:
// `WidgetDrawView` is made with no `action`, no `landing` and no busy dimming, so a button, a link or a control could not act
// here even if the decoder let one through. The one thing a tap does is turn a page of a paged list, which calls nothing.
// A tap anywhere else on the notification is the system's.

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

/// Picks the text scale of an area: the user's Dynamic Type factor, lowered to the largest step at which the whole tree fits
/// the cap (`NotificationContentLimits.fit`), measured with the same engine view the area draws.
@available(iOS 16.0, *)
@MainActor
enum NotificationContentFitter {
  /// The body text size of each Dynamic Type step over the default (17 pt). Read from the environment, which iOS sets from
  /// the user's setting; the table is explicit because `ScaledMetric` does not follow the environment off a device.
  static func factor(_ size: DynamicTypeSize) -> Double {
    switch size {
    case .xSmall: return 14 / 17
    case .small: return 15 / 17
    case .medium: return 16 / 17
    case .large: return 1
    case .xLarge: return 19 / 17
    case .xxLarge: return 21 / 17
    case .xxxLarge: return 23 / 17
    case .accessibility1: return 28 / 17
    case .accessibility2: return 33 / 17
    case .accessibility3: return 40 / 17
    case .accessibility4: return 47 / 17
    case .accessibility5: return 53 / 17
    @unknown default: return 1
    }
  }

  static func fit(draw: WidgetDraw, width: Double, typeSize: DynamicTypeSize) -> NotificationContentLimits.ScaleFit {
    let layoutWidth = NotificationContentLimits.layoutWidth(width)
    return NotificationContentLimits.fit(userScale: factor(typeSize), cap: NotificationContentLimits.cap(for: draw)) { scale in
      naturalHeight(of: draw, width: layoutWidth / scale)
    }
  }

  /// The tree's own height when laid out `width` wide.
  private static func naturalHeight(of draw: WidgetDraw, width: Double) -> Double {
    let probe = WidgetDrawView(draw: draw).fixedSize(horizontal: false, vertical: true).frame(width: CGFloat(width))
    let room = CGSize(width: CGFloat(width), height: .greatestFiniteMagnitude)
    #if canImport(UIKit)
      return Double(UIHostingController(rootView: probe).sizeThatFits(in: room).height)
    #else
      return Double(NSHostingController(rootView: probe).sizeThatFits(in: room).height)
    #endif
  }
}

@available(iOS 16.0, *)
struct NotificationContentView: View {
  let draw: WidgetDraw
  /// The scale and height the area is drawn at: the one source of the size, the placement and the zoom.
  let fit: NotificationContentLimits.ScaleFit
  @ObservedObject var pages: NotificationPages
  @Environment(\.colorScheme) private var colorScheme

  /// The card every content sits on, the same for every app: one raised surface step of the palette, continuous corners
  /// that clip what is inside (a colour bar follows the corner). The tree holds only what is inside it.
  static let cardCorner: CGFloat = 14

  /// Before the first measure: nothing to draw yet.
  static let unmeasured = NotificationContentLimits.ScaleFit(scale: 1, points: 0, clipped: false)

  var body: some View {
    ScaledBlock(scale: CGFloat(fit.scale)) {
      WidgetDrawView(draw: draw, pageBook: pages.book, turnPage: { pages.turn($0, by: $1) })
        .fixedSize(horizontal: false, vertical: true)
        .scaleEffect(CGFloat(fit.scale), anchor: .topLeading)
    }
    .frame(height: CGFloat(fit.points), alignment: .top)
    .background((colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.surfaceHover.swiftUI)
    .clipShape(RoundedRectangle(cornerRadius: Self.cardCorner, style: .continuous))
  }
}

#if canImport(UIKit)
  /// The UIKit side of the area: a transparent hosting controller whose height for a width is what the view controller
  /// reserves. The text scale is measured per width and text size and kept, so asking again for the same costs nothing; the
  /// fit says whether the cap cut the area, so the view controller can log it.
  @available(iOS 16.0, *)
  @MainActor
  final class NotificationContentHost: UIHostingController<NotificationContentView> {
    private let draw: WidgetDraw
    private let pages: NotificationPages
    private var measured: (width: Double, size: DynamicTypeSize, fit: NotificationContentLimits.ScaleFit)?

    init(draw: WidgetDraw, pages: NotificationPages) {
      self.draw = draw
      self.pages = pages
      super.init(rootView: NotificationContentView(draw: draw, fit: NotificationContentView.unmeasured, pages: pages))
      view.backgroundColor = .clear
      // The system sizes the content extension; this controller never drives its own bounds.
      sizingOptions = []
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    private var typeSize: DynamicTypeSize {
      DynamicTypeSize(traitCollection.preferredContentSizeCategory) ?? .large
    }

    /// The scale and height this area takes at `width`, whole or clipped at the cap; the root view is redrawn when it changed.
    func fit(for width: CGFloat) -> NotificationContentLimits.ScaleFit {
      let layoutWidth = NotificationContentLimits.layoutWidth(Double(width))
      let size = typeSize
      if let measured, measured.width == layoutWidth, measured.size == size { return measured.fit }
      let fit = NotificationContentFitter.fit(draw: draw, width: layoutWidth, typeSize: size)
      measured = (layoutWidth, size, fit)
      rootView = NotificationContentView(draw: draw, fit: fit, pages: pages)
      return fit
    }

    /// The height this area takes at `width` (already capped).
    func height(for width: CGFloat) -> CGFloat { CGFloat(fit(for: width).points) }

    /// The area was cut at the cap in the last measure.
    var isClipped: Bool { measured?.fit.clipped ?? false }
  }
#endif
