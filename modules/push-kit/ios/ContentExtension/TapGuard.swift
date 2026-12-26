import UIKit
import WebKit

/// Takes a touch away from the notification's controls once it is no tap (`TapRule`). It sits on the extension's root view, so
/// every control below it, UIKit or SwiftUI, is covered without knowing about it: the control sees its touch cancelled, ends
/// its pressed look and runs nothing. A tap passes through at once, and so does an activation of VoiceOver or Switch Control.
final class TapGuard: UIGestureRecognizer {
  private var rules: [UITouch: TapRule] = [:]

  init() {
    super.init(target: nil, action: nil)
    // Only the end of a touch waits for the verdict, and the verdict is given in the same event.
    cancelsTouchesInView = true
    delaysTouchesBegan = false
    delaysTouchesEnded = true
  }

  /// What is under a finger was replaced: the fingers down now press nothing.
  func dropTouches() {
    guard !rules.isEmpty else { return }
    for touch in rules.keys { rules[touch]?.drop() }
    judge()
  }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    for touch in touches {
      if Self.slides(touch.view) { ignore(touch, for: event) } else { rules[touch] = Self.sample(touch).map(TapRule.init(start:)) }
    }
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    follow(touches)
    judge()
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    follow(touches)
    judge()
    finish(touches, as: .ended)
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { finish(touches, as: .cancelled) }

  override func reset() {
    super.reset()
    rules = [:]
  }

  /// The strip still scrolls sideways: it hears of the same finger and is not stopped by this one.
  override func canPrevent(_ other: UIGestureRecognizer) -> Bool { !(other.view is UIScrollView && other is UIPanGestureRecognizer) }
  override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

  private func follow(_ touches: Set<UITouch>) {
    for touch in touches { if let sample = Self.sample(touch) { rules[touch]?.move(to: sample) } }
  }

  private func judge() {
    guard state == .possible, rules.values.contains(where: { !$0.isTap }) else { return }
    state = .began
    rules.keys.flatMap { $0.gestureRecognizers ?? [] }.filter(cancels).forEach {
      $0.isEnabled = false
      $0.isEnabled = true
    }
  }

  /// A SwiftUI button held a moment has begun its own recognizer, and one that has begun is no longer prevented by another: it
  /// is cancelled by hand. Only those inside the notification, never a scroll view's.
  private func cancels(_ other: UIGestureRecognizer) -> Bool {
    guard other !== self, let root = view, let owner = other.view, owner !== root else { return false }
    return owner.isDescendant(of: root) && !(owner is UIScrollView)
  }

  /// With every finger up: nothing was taken from the controls, or there is nothing left to take.
  private func finish(_ touches: Set<UITouch>, as end: UIGestureRecognizer.State) {
    touches.forEach { rules[$0] = nil }
    guard rules.isEmpty else { return }
    state = state == .possible ? .failed : end
  }

  /// A clip's slider follows the finger, and the live page has its own touches (press and hold to talk).
  private static func slides(_ view: UIView?) -> Bool {
    sequence(first: view, next: { $0?.superview }).contains { $0 is UISlider || $0 is WKWebView }
  }

  private static func sample(_ touch: UITouch) -> TapRule.Sample? {
    guard let window = touch.window else { return nil }
    let screen = window.screen.coordinateSpace
    let finger = window.convert(touch.location(in: nil), to: screen)
    let content = window.convert(CGPoint.zero, to: screen)
    return TapRule.Sample(
      finger: TapRule.Point(x: Double(finger.x), y: Double(finger.y)), content: TapRule.Point(x: Double(content.x), y: Double(content.y)))
  }
}
