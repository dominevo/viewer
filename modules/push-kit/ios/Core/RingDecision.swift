import Foundation

/// Why the system is told a call is over.
public enum RingEndReason: Equatable {
  /// The push could not be read: nothing to show, but the system was owed a call.
  case failed
  /// The hub withdrew the ring (answered elsewhere, timed out on the hub).
  case remoteEnded
  /// Nobody answered in time.
  case unanswered
  /// Another phone answered.
  case answeredElsewhere
}

/// What one call push asks the phone to do.
///
/// Every action REPORTS a call to the system: the platform terminates an app that receives a call push
/// and does not report a call, and stops delivering them after a few. So the rule is encoded here, where a
/// test can see it: a push that cannot be used is `.reportThenEnd`, never "ignored".
public enum RingAction: Equatable {
  /// Show the call and let it ring for `seconds`.
  case ring(RingPayload, seconds: TimeInterval)
  /// Report a call for this push, then end it at once. `why` is logged.
  case reportThenEnd(callUUID: UUID, name: String?, reason: RingEndReason, why: String)
}

public enum RingDecision {
  /// `liveCalls` are the system call ids this process is showing right now. `mayRing`: somebody is signed in on the
  /// hub the push came from (`RingBarrier`).
  public static func decide(
    _ parsed: RingPayload.Parsed, liveCalls: Set<UUID>, mayRing: Bool, now: Date = Date(),
    freshCallUUID: () -> UUID = UUID.init
  ) -> RingAction {
    switch parsed {
    case .invalid(let reason):
      return .reportThenEnd(callUUID: freshCallUUID(), name: nil, reason: .failed, why: "unreadable: \(reason.rawValue)")
    case .ring(let ring):
      let uuid = ring.callUUID
      // No camera name: nobody on this phone is entitled to it.
      if !mayRing { return .reportThenEnd(callUUID: uuid, name: nil, reason: .failed, why: "nobody signed in on this hub") }
      switch ring.operation {
      case .cancel:
        // A cancel is a call push like any other: it is reported (the system errors on a call that already exists,
        // which still counts), and then the live ring, if any, is ended.
        return .reportThenEnd(
          callUUID: uuid, name: ring.displayName,
          reason: ring.reason == "answered-elsewhere" ? .answeredElsewhere : .remoteEnded,
          why: liveCalls.contains(uuid) ? "cancelled by the hub" : "cancel for an unknown ring")
      case .ring:
        let seconds = ring.ringSeconds(now: now)
        if seconds <= 0 {
          return .reportThenEnd(callUUID: uuid, name: ring.displayName, reason: .unanswered, why: "arrived after its expiry")
        }
        return .ring(ring, seconds: seconds)
      }
    }
  }
}
