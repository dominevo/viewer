import SwiftUI

#if canImport(PushKitCore)
  import PushKitCore
#endif
#if canImport(WidgetViews)
  // The render harness compiles this file as its own module; the extension compiles it next to `WidgetViews`.
  @testable import WidgetViews
#endif

// The area an app describes in its own expanded notification (planning#1502), drawn by the engine the widgets use. The
// tree arrives resolved (`NotificationContent.draw`); this file only paints it. It is deliberately NOT interactive:
// `WidgetDrawView` is made with its defaults (no `action`, no `landing`, no busy dimming), so a button, a link or a
// control could not act here even if the decoder let one through. A tap on the notification is the system's.

/// The tree at the notification's width, zoomed by the Dynamic Type factor: the engine's fixed point scale does not follow
/// the user's text size, so the host lays the tree out at `width / scale` and scales the result, which makes the text and the
/// room around it grow together. The height is what the zoomed tree needs, capped by `NotificationContentLimits.maxHeight`.
@available(iOS 16.0, *)
struct ScaledFit: Layout {
  let scale: CGFloat

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    guard let child = subviews.first else { return .zero }
    let width = CGFloat(NotificationContentLimits.layoutWidth(proposal.width.map(Double.init)))
    let factor = CGFloat(NotificationContentLimits.textScale(Double(scale)))
    let natural = child.sizeThatFits(ProposedViewSize(width: width / factor, height: nil)).height
    let fit = NotificationContentLimits.height(natural: Double(natural), scale: Double(factor))
    return CGSize(width: width, height: CGFloat(fit.points))
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let factor = CGFloat(NotificationContentLimits.textScale(Double(scale)))
    let width = CGFloat(NotificationContentLimits.layoutWidth(Double(bounds.width)))
    subviews.first?.place(
      at: bounds.origin, anchor: .topLeading, proposal: ProposedViewSize(width: width / factor, height: nil))
  }
}

@available(iOS 16.0, *)
struct NotificationContentView: View {
  let draw: WidgetDraw
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.colorScheme) private var colorScheme

  /// The card every content sits on, the same for every app: one raised surface step of the palette, continuous corners
  /// that clip what is inside (a colour bar follows the corner). The tree holds only what is inside it.
  static let cardCorner: CGFloat = 14

  private var scale: CGFloat { CGFloat(NotificationContentLimits.textScale(Self.factor(typeSize))) }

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

  var body: some View {
    ScaledFit(scale: scale) {
      WidgetDrawView(draw: draw)
        .fixedSize(horizontal: false, vertical: true)
        .scaleEffect(scale, anchor: .topLeading)
    }
    .background((colorScheme == .light ? PaletteScheme.light : PaletteScheme.dark).palette.surfaceHover.swiftUI)
    .clipShape(RoundedRectangle(cornerRadius: Self.cardCorner, style: .continuous))
  }
}

#if canImport(UIKit)
  import UIKit

  /// The UIKit side of the area: a transparent hosting controller whose height for a width is what the view controller
  /// reserves. It reports whether the cap cut the area, so the view controller can log it once.
  @available(iOS 16.0, *)
  @MainActor
  final class NotificationContentHost: UIHostingController<NotificationContentView> {
    init(draw: WidgetDraw) {
      super.init(rootView: NotificationContentView(draw: draw))
      view.backgroundColor = .clear
      // The system sizes the content extension; this controller never drives its own bounds.
      sizingOptions = []
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("not used") }

    /// The height this area takes at `width` (already capped).
    func height(for width: CGFloat) -> CGFloat {
      sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude)).height
    }
  }
#endif
