import UIKit

/// The place of the app's content area in the stack (planning#1502). It holds the SwiftUI host only while there is an area to
/// draw, so a notification without one, a failure and a build below iOS 16 are all the same empty, zero-height slot. The host
/// is released the moment the notification is replaced.
@MainActor
final class ContentSlot: UIView {
  /// The page of each paged list: here and not in the host, which is made anew each time the content is read.
  private let pages = NotificationPages()
  private var host: UIViewController?
  private var measure: ((CGFloat) -> CGFloat)?
  private var clipped: (() -> Bool)?

  /// The light/dark appearance or the text size changed: the area redraws itself, its height may have changed.
  var onTraitChange: (() -> Void)?

  var isShowing: Bool { host != nil }

  /// Draws `content` below `parent`. False (nothing drawn) where the area cannot be drawn.
  @discardableResult
  func show(_ content: NotificationContent, in parent: UIViewController) -> Bool {
    clear()
    guard #available(iOS 16.0, *) else { return false }
    let hosting = NotificationContentHost(draw: content.draw(), inset: content.cardInset, pages: pages)
    parent.addChild(hosting)
    hosting.view.translatesAutoresizingMaskIntoConstraints = false
    addSubview(hosting.view)
    NSLayoutConstraint.activate([
      hosting.view.topAnchor.constraint(equalTo: topAnchor),
      hosting.view.leadingAnchor.constraint(equalTo: leadingAnchor),
      hosting.view.trailingAnchor.constraint(equalTo: trailingAnchor),
      hosting.view.bottomAnchor.constraint(equalTo: bottomAnchor),
    ])
    hosting.didMove(toParent: parent)
    host = hosting
    measure = { [weak hosting] width in hosting?.height(for: width) ?? 0 }
    clipped = { [weak hosting] in hosting?.isClipped ?? false }
    return true
  }

  /// Releases the host: nothing of the previous notification stays in memory.
  func clear() {
    if let host {
      host.willMove(toParent: nil)
      host.view.removeFromSuperview()
      host.removeFromParent()
    }
    host = nil
    measure = nil
    clipped = nil
    isHidden = true
  }

  /// The notification was closed: its paged lists start at their first page when it is opened again.
  func forgetPages() { pages.reset() }

  /// The height the area takes at `width`, already capped; 0 when nothing is drawn.
  func height(forWidth width: CGFloat) -> CGFloat { measure?(width) ?? 0 }

  /// The area was cut at the cap in the last measure (even at the lowest text scale); the fit says so, nothing derives it.
  var isClipped: Bool { clipped?() ?? false }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if isShowing { onTraitChange?() }
  }
}
