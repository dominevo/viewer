import Foundation

/// The completion handlers the system gives with the events of a session in the background.
///
/// Each is called exactly once: the system counts a handler that is not called against the app, and holds back the
/// events of its other sessions. One that belongs to a session of somebody else is answered at once.
public final class UploadSessionEvents {
  private let identifier: String
  private let lock = NSLock()
  private var waiting: [Int: () -> Void] = [:]
  private var last = 0

  public init(identifier: String) {
    self.identifier = identifier
  }

  /// The ticket under which the handler waits for `finish`, or nil when the session is not ours.
  public func handle(_ identifier: String, completion: @escaping () -> Void) -> Int? {
    guard identifier == self.identifier else {
      completion()
      return nil
    }
    lock.lock()
    defer { lock.unlock() }
    last += 1
    waiting[last] = completion
    return last
  }

  /// Every event was delivered, and what they said is on disk.
  public func finish() {
    take { _ in true }
  }

  /// The most this one may wait is over, whether or not its events came.
  public func expire(_ ticket: Int) {
    take { $0 == ticket }
  }

  private func take(_ which: (Int) -> Bool) {
    lock.lock()
    let ready = waiting.filter { which($0.key) }
    for ticket in ready.keys { waiting[ticket] = nil }
    lock.unlock()
    for completion in ready.sorted(by: { $0.key < $1.key }) { completion.value() }
  }
}
