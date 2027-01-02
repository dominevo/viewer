import UIKit

/// The place of the answer block in the stack (planning#1504), right below the content area. It holds the SwiftUI host only
/// while there is a block to draw: a content that asks nothing and a build below iOS 16 are the same empty, zero-height
/// slot. While the block's state is read the host is there but concealed: it is laid out and measured, so the parts
/// below it stand where they will stay, and it shows its empty card and takes no touch. The host is kept across states (a
/// marked answer redraws it, nothing is rebuilt) and released the moment the notification is replaced.
@MainActor
final class AskSlot: UIView {
  private var host: UIViewController?
  private var update: ((AskState) -> Void)?
  private var measure: ((CGFloat) -> CGFloat)?
  private var join: ((Bool) -> Void)?
  private var hide: ((Bool) -> Void)?
  private var isJoined = false

  /// The light/dark appearance or the text size changed: the block redraws itself, its height may have changed.
  var onTraitChange: (() -> Void)?
  var onChoose: ((String) -> Void)?
  var onAdvance: (() -> Void)?
  var onOpen: (() -> Void)?

  var isShowing: Bool { host != nil }

  /// The place is held and nothing is drawn in it yet.
  private(set) var isConcealed = false

  /// Draws `state`, or nothing for nil. `concealed` holds the place of a block whose state is still being read.
  func show(_ state: AskState?, concealed: Bool = false, in parent: UIViewController) {
    guard let state else { return clear() }
    defer { conceal(concealed) }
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
    join = { [weak hosting] in hosting?.join($0) }
    hide = { [weak hosting] in hosting?.conceal($0) }
    hosting.join(isJoined)
  }

  /// The block is the lower half of the header's card (planning#1818), or a card of its own. Set before it is measured.
  func setJoined(_ joined: Bool) {
    guard joined != isJoined else { return }
    isJoined = joined
    join?(joined)
  }

  private func conceal(_ concealed: Bool) {
    isConcealed = concealed && host != nil
    // The block itself leaves its content out and keeps its card: joined to the header, a concealed block that drew
    // nothing would leave half a card.
    hide?(concealed)
    host?.view.isUserInteractionEnabled = !concealed
    host?.view.accessibilityElementsHidden = concealed
  }

  /// Releases the host: nothing of the previous notification stays in memory.
  func clear() {
    isConcealed = false
    if let host {
      host.willMove(toParent: nil)
      host.view.removeFromSuperview()
      host.removeFromParent()
    }
    host = nil
    update = nil
    measure = nil
    join = nil
    hide = nil
    isHidden = true
  }

  /// The height the block takes at `width`; 0 when nothing is drawn.
  func height(forWidth width: CGFloat) -> CGFloat { measure?(width) ?? 0 }

  override func traitCollectionDidChange(_ previous: UITraitCollection?) {
    super.traitCollectionDidChange(previous)
    if isShowing { onTraitChange?() }
  }
}
