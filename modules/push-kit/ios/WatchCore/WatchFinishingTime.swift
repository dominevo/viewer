import Foundation

/// Time from the system to finish a request when the watch would suspend the process, as when the wrist goes down right after
/// a tap in the long look (planning#1557).
public enum WatchFinishingTime {
  /// Asks for the time. The block runs on a queue of the system's: the process is kept until it returns, and it is called
  /// again with true, or only with true, when there is no time (left).
  public typealias Ask = (_ block: @escaping @Sendable (_ expired: Bool) -> Void) -> Void

  /// Holds the time while `work` runs. It is given back when the work ends, however it ends, and when the time runs out; the
  /// work itself goes on either way.
  public static func hold<Result>(ask: Ask, work: () async -> Result) async -> Result {
    let release = DispatchSemaphore(value: 0)
    defer { release.signal() }
    ask { expired in if expired { release.signal() } else { release.wait() } }
    return await work()
  }
}
