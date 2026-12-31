import Foundation

#if canImport(LiveCallCore)
  import LiveCallCore
#endif

/// One ring as the owner of doorbell calls knows it.
public struct DoorbellRing: Equatable, Sendable {
  /// The system's id of the call.
  public let uuid: UUID
  /// The hub's id of the ring.
  public let callId: String
  public let camera: Int
  /// Which registration of this phone is the hub that rang; `nil` when the push named none.
  public let hubKey: String?

  public init(uuid: UUID, callId: String, camera: Int, hubKey: String?) {
    self.uuid = uuid
    self.callId = callId
    self.camera = camera
    self.hubKey = hubKey
  }
}

/// What is asked of `call-live/<callId>` with the phone's own credential: its pass, that it answered, that it hung up.
public enum CallLiveVerb: Equatable, Sendable {
  case get, answered, hangUp
}

/// `asked`: the https address the question went to. It may answer on any thread.
public typealias CallLive = (
  _ verb: CallLiveVerb, _ ring: DoorbellRing, _ answered: @escaping (_ status: Int?, _ body: Data, _ asked: URL?) -> Void
) -> Void

/// How the system's call layer says a call of this owner is over.
public enum RingEnd: Equatable, Sendable {
  case hungUp, declined, cancelled, answeredElsewhere, unanswered, reset

  var cause: LiveCallEnd { self == .hungUp || self == .declined ? .hungUp : .cancelled }
  /// Does this phone tell the hub it hung up. Not for a ring it never took part in ending.
  var hangsUp: Bool { self != .answeredElsewhere && self != .unanswered }
}

/// How the system is told that this side ended a call.
public enum SystemCallEnd: Equatable, Sendable {
  case failed, remoteEnded

  init(_ cause: LiveCallEnd) {
    switch cause {
    case .audioUnavailable, .failed, .connectionLost, .interrupted, .hub(.hubTooOld), .hub(.refused): self = .failed
    case .hungUp, .cancelled, .tooLong, .hub: self = .remoteEnded
    }
  }
}

/// An end of an answered call that nobody asked for: what the person is told. A hang-up, a ring taken back or answered
/// elsewhere, the ten minutes and another call taking the phone are none.
public enum CallFailure: String, Equatable, Sendable {
  case notConnected = "not-connected"
  case lost

  /// `wasLive`: the person had the call, so it is a connection that was lost.
  init?(_ cause: LiveCallEnd, wasLive: Bool) {
    switch cause {
    case .hungUp, .cancelled, .tooLong, .interrupted, .hub(.hungUp): return nil
    case .audioUnavailable, .failed, .connectionLost, .hub: self = wasLive ? .lost : .notConnected
    }
  }
}

/// Says each failure once: by a notification when no screen of the app is up, else the call's page says it.
public struct FailureTelling {
  private var byNotification: [String: Bool] = [:]

  public init() {}

  public mutating func tell(_ callId: String, isAppOnScreen: Bool, notify: () -> Void) {
    guard byNotification[callId] == nil else { return }
    byNotification[callId] = !isAppOnScreen
    if !isAppOnScreen { notify() }
  }

  /// No notification stands for this failure: JavaScript has yet to open the page, also in an app the answer started.
  public func isSaidByPage(_ callId: String) -> Bool { byNotification[callId] == false }
}

public struct DoorbellState: Equatable, Sendable {
  public let ring: DoorbellRing
  public let status: LiveCallStatus
  /// Why it is over, as a word; `nil` while it is on.
  public let end: String?
  /// The app has to hand in a pass (`PassNeed`).
  public let needsPass: Bool
  /// This phone tells the hub the end of the call itself (`call-live`, its own credential): the app need not.
  public let tellsHub: Bool
  /// Set on the end of an answered call that failed.
  public var failure: CallFailure?
}

/// The system's call layer, as far as the owner needs it. Everything may be called on the calls' queue.
public protocol CallSystem: AnyObject {
  func end(_ uuid: UUID, _ how: SystemCallEnd)
  /// Ask the system to show the call muted or not.
  func mute(_ uuid: UUID, muted: Bool)
  func state(_ state: DoorbellState)
  func talkRefused(_ ring: DoorbellRing, _ reason: TalkRefusal)
}

/// Which answered call the system's audio session is for: the one answered last that is not over.
struct AudioOwners {
  private var answeredCalls: [(uuid: UUID, isWalkie: Bool)] = []

  var doorbell: UUID? { answeredCalls.last.flatMap { $0.isWalkie ? nil : $0.uuid } }
  var hasDoorbell: Bool { answeredCalls.contains { !$0.isWalkie } }

  mutating func answered(_ uuid: UUID, isWalkie: Bool) {
    ended(uuid)
    answeredCalls.append((uuid, isWalkie))
  }

  mutating func ended(_ uuid: UUID) { answeredCalls.removeAll { $0.uuid == uuid } }
}

/// Set once, read from any thread.
final class Flag: @unchecked Sendable {
  private let lock = NSLock()
  private var value = false

  var isSet: Bool { lock.withLock { value } }
  func set() { lock.withLock { value = true } }
}
