import UIKit

/// The place of the answer block in the stack (planning#1504), right below the content area. It holds the SwiftUI host only
/// while there is a block to draw: a content that asks nothing, a state still being read and a build below iOS 16 are all
/// the same empty, zero-height slot. The host is kept across states (a marked answer redraws it, nothing is rebuilt) and
/// released the moment the notification is replaced.
@MainActor
final class AskSlot: UIView {
  private var host: UIViewController?
  private var update: ((AskState) -> Void)?
  private var measure: ((CGFloat) -> CGFloat)?

  /// The light/dark appearance or the text size changed: the block redraws itself, its height may have changed.
  var onTraitChange: (() -> Void)?
  var onChoose: ((String) -> Void)?
  var onAdvance: (() -> Void)?
  var onOpen: (() -> Void)?

  var isShowing: Bool { host != nil }

  /// Draws `state`, or nothing for nil.
  func show(_ state: AskState?, in parent: UIViewController) {
    guard let state else { return clear() }
    if let update { return update(state) }
    guard #available(iOS 16.0, *) else { return }
    let hosting = AskBlockHost(
      state: state, words: .native(),
      onChoose: { [weak self] in self?.onChoose?($0) }, onAdvance: { [weak self] in self?.onAdvance?() },
      onOpen: { [weak self] in self?.onOpen?() })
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

  /// The height the block takes at `width`; 0 when nothing is drawn.
  func height(forWidth width: CGFloat) -> CGFloat { measure?(width) ?? 0 }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if isShowing { onTraitChange?() }
  }
}
