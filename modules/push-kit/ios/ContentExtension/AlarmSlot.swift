import UIKit

/// The place of the alarm's buttons in the stack (planning#1550), under the content area. It holds the SwiftUI host only while
/// there are buttons to draw. Which ones, and what a tap does, is `AlarmPanel` (Core).
@MainActor
final class AlarmSlot: UIView {
  private var host: UIViewController?
  private var update: ((AlarmButtons) -> Void)?
  private var measure: ((CGFloat) -> CGFloat)?

  /// The light/dark appearance or the text size changed: the buttons redraw themselves, their height may have changed.
  var onTraitChange: (() -> Void)?
  var onTap: ((String) -> Void)?
  /// The slot was placed: its top in the stack and its height.
  var onPlaced: ((CGFloat, CGFloat) -> Void)?

  /// SwiftUI hosting needs iOS 16, and a slot outside the stack is not on screen.
  var canDraw: Bool {
    guard #available(iOS 16.0, *) else { return false }
    return superview != nil
  }

  var isShowing: Bool { host != nil }

  /// Draws `buttons`, or nothing for nil.
  func show(_ buttons: AlarmButtons?, in parent: UIViewController) {
    guard let buttons else { return clear() }
    if let update { return update(buttons) }
    guard #available(iOS 16.0, *) else { return }
    let hosting = AlarmButtonsHost(buttons: buttons, onTap: { [weak self] in self?.onTap?($0) })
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
    update = { [weak hosting] in hosting?.show($0) }
    measure = { [weak hosting] width in hosting?.height(for: width) ?? 0 }
  }

  /// Releases the host: nothing of the previous notification stays in memory.
  func clear() {
    if let host {
      host.willMove(toParent: nil)
      host.view.removeFromSuperview()
      host.removeFromParent()
    }
    host = nil
    update = nil
    measure = nil
    isHidden = true
  }

  /// The height the buttons take at `width`; 0 when nothing is drawn.
  func height(forWidth width: CGFloat) -> CGFloat { measure?(width) ?? 0 }

  // The stack places its views after the controller's own layout callback, and moving a view does not lay it out: the slot
  // hears of a new place only here.
  override var center: CGPoint { didSet { placed() } }
  override var bounds: CGRect { didSet { placed() } }
  override var frame: CGRect { didSet { placed() } }

  private func placed() {
    if isShowing { onPlaced?(center.y - bounds.height / 2, bounds.height) }
  }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if isShowing { onTraitChange?() }
  }
}
