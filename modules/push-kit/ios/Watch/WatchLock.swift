import Foundation
import LocalAuthentication

/// Whether the wearer is authenticated now (planning#1550): the passcode was entered and the watch has been on the wrist ever
/// since. That is the system's `deviceOwnerAuthenticationWithWristDetection`; it fails on a watch taken off or locked, and
/// where wrist detection is off it succeeds only with the passcode, entered now. Anything but a success reads as locked.
enum WatchLock {
  private static let policy = LAPolicy.deviceOwnerAuthenticationWithWristDetection
  /// The system takes no empty reason; the watch does not show it.
  private static let reason = "alarm"
  /// How long the notification may wait for the silent proof before its buttons are laid out.
  private static let silentWait: DispatchTimeInterval = .milliseconds(300)

  /// False where no proof can ever be given, as on a watch without a passcode.
  static var canProve: Bool { LAContext().canEvaluatePolicy(policy, error: nil) }

  /// A proof that asks the wearer nothing. It waits, because the system takes a notification's buttons only inside
  /// `didReceive`; with no answer in time the buttons stay in the system's list.
  static func isProvenSilently() -> Bool {
    let context = LAContext()
    context.interactionNotAllowed = true
    guard context.canEvaluatePolicy(policy, error: nil) else { return false }
    let answer = Answer()
    context.evaluatePolicy(policy, localizedReason: reason) { success, _ in answer.give(success) }
    defer { context.invalidate() }
    return answer.wait(silentWait)
  }

  /// A proof made for one tap: silent on an unlocked wrist, else the system asks for the passcode.
  static func prove() async -> WatchProof {
    let context = LAContext()
    return await withCheckedContinuation { continuation in
      context.evaluatePolicy(policy, localizedReason: reason) { success, error in
        continuation.resume(returning: WatchProof(success: success, error: error))
      }
    }
  }

  /// The one answer of a callback that comes on a queue of the system's.
  private final class Answer: @unchecked Sendable {
    private let lock = NSLock()
    private let given = DispatchSemaphore(value: 0)
    private var success = false

    func give(_ value: Bool) {
      lock.withLock { success = value }
      given.signal()
    }

    func wait(_ limit: DispatchTimeInterval) -> Bool {
      given.wait(timeout: .now() + limit) == .success && lock.withLock { success }
    }
  }
}
