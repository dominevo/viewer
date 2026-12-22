import Foundation

/// The walkie phase name as JS last saw it, readable from any thread. The engine lives on the main actor and JS
/// functions run elsewhere, so a synchronous getter reads this copy instead of crossing actors.
final class WalkiePhaseMirror: @unchecked Sendable {
  private let lock = NSLock()
  private var name = "idle"

  var value: String {
    lock.lock()
    defer { lock.unlock() }
    return name
  }

  func set(_ phase: String) {
    lock.lock()
    name = phase
    lock.unlock()
  }
}
