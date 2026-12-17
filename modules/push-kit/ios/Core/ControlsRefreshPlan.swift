import Foundation

/// When the control row of an open notification reads the hub again. An actuator (a lock) reports its new
/// state seconds AFTER the hub accepted the command, so the one read right after a run sees the old state.
///
/// Two schedules, both bounded, both driven by a clock passed in (no timer here):
/// - a SETTLE after a run: reads at `settleOffsets` seconds from the answer, ended early as soon as the run
///   target's state differs from the one before the run;
/// - a SLOW refresh while the notification is on screen: every `slowInterval`, for at most `slowLimit`.
public struct ControlsRefreshPlan: Equatable {
  public static let settleOffsets: [TimeInterval] = [1, 2, 4, 8, 15]
  public static let slowInterval: TimeInterval = 10
  public static let slowLimit: TimeInterval = 180

  private struct Settle: Equatable {
    let key: String
    let before: String?
    let start: Date
    var step = 0
  }

  private var settle: Settle?
  private var slowStart: Date?

  public init() {}

  /// The chip being waited on, nil when no settle is running.
  public var settlingKey: String? { settle?.key }

  /// The notification is on screen with a usable token: the slow refresh starts.
  public mutating func startVisible(now: Date) { slowStart = now }

  /// A run answered: wait for `key` to leave `before`. A chip with no state has nothing to leave (an action,
  /// an unreadable device): there is no settle, and nothing is held busy.
  public mutating func startSettle(key: String, before: String?, now: Date) {
    guard let before else { return }
    settle = Settle(key: key, before: before, start: now)
  }

  /// The extension went away, the notification changed or the token is gone: nothing is read again.
  public mutating func stop() {
    settle = nil
    slowStart = nil
  }

  /// A read finished (answered or not). `state` is the raw state of the settling chip now; nil when unknown
  /// or the chip is gone, which is "no change yet" like a failed read: only a known, different state ends it.
  public mutating func listed(state: String?, answered: Bool, now: Date) {
    guard var current = settle else { return }
    if answered, let state, state != current.before {
      settle = nil
      return
    }
    let elapsed = now.timeIntervalSince(current.start)
    current.step = ControlsRefreshPlan.settleOffsets.firstIndex { $0 > elapsed } ?? ControlsRefreshPlan.settleOffsets.count
    settle = current.step >= ControlsRefreshPlan.settleOffsets.count ? nil : current
  }

  /// Seconds until the next read, nil when none is wanted.
  public func nextDelay(now: Date) -> TimeInterval? {
    var delays: [TimeInterval] = []
    if let settle, settle.step < ControlsRefreshPlan.settleOffsets.count {
      delays.append(settle.start.addingTimeInterval(ControlsRefreshPlan.settleOffsets[settle.step]).timeIntervalSince(now))
    }
    if let slowStart, now.timeIntervalSince(slowStart) < ControlsRefreshPlan.slowLimit {
      delays.append(ControlsRefreshPlan.slowInterval)
    }
    return delays.min().map { max(0, $0) }
  }
}
