import Foundation

/// Time from the system to finish a request once the notification is closed, which suspends the process (planning#1550). The
/// watch has its own form of it, around an async work (`WatchFinishingTime`).
public enum FinishingTime {
  /// Asks for the time. The block runs on a queue of the system's: the process is kept until it returns, and it is called
  /// again with true, or only with true, when there is no time (left).
  public typealias Ask = (_ block: @escaping @Sendable (_ expired: Bool) -> Void) -> Void

  /// Asks for the time now; the answer gives it back. It is given back by itself when the time runs out.
  public static func hold(ask: Ask) -> () -> Void {
    let finished = DispatchSemaphore(value: 0)
    ask { expired in if expired { finished.signal() } else { finished.wait() } }
    return { finished.signal() }
  }
}
