import Foundation

#if canImport(LiveCallCore)
  import LiveCallCarriers
  import LiveCallCore
#endif

public enum LiveCallState: Equatable, Sendable {
  /// No line to the hub yet, or none any more while it still rings.
  case preparing
  case ringing
  case connecting
  case live
  case reconnecting
  case ended(LiveCallEnd)
}

/// What there is to hear of the camera. A call is on once its line is open, whatever there is to hear.
public enum CameraSound: String, Equatable, Sendable {
  /// The line is not open yet, or is being opened again.
  case pending
  /// A sleeping camera is coming up.
  case waking
  /// The camera gives no sound: the person listens to nothing and can still talk.
  case silent
  case on
}

/// Why a call is over. The first cause wins.
public enum LiveCallEnd: Equatable, Sendable {
  case hungUp
  /// The hub or the other side of the ring took the call back.
  case cancelled
  /// The system gave no audio, or the engine did not start.
  case audioUnavailable
  /// The line to the camera did not open in time after the answer.
  case failed
  case connectionLost
  case tooLong
  /// The system took the audio and did not give it back.
  case interrupted
  /// The hub's own word: too old, goodbye, refused or ended.
  case hub(CallEnd)
}

public struct LiveCallStatus: Equatable, Sendable {
  public var state: LiveCallState
  public var isMuted: Bool
  public var route: CallRoute
  public var isMicrophoneDenied: Bool
  /// The hub knows this phone on the line that is on.
  public var isConnected: Bool
  public var sound: CameraSound
  /// No way to the hub got through: every one failed, or none did for the time a line has to open.
  public var isHubOutOfReach: Bool

  public init(
    state: LiveCallState, isMuted: Bool = true, route: CallRoute = .automatic, isMicrophoneDenied: Bool = false,
    isConnected: Bool = false, sound: CameraSound = .pending, isHubOutOfReach: Bool = false
  ) {
    self.state = state
    self.isMuted = isMuted
    self.route = route
    self.isMicrophoneDenied = isMicrophoneDenied
    self.isConnected = isConnected
    self.sound = sound
    self.isHubOutOfReach = isHubOutOfReach
  }
}

public enum LiveCallNews: Equatable, Sendable {
  /// Something of the status changed.
  case status(LiveCallStatus)
  /// The hub does not give the talk. Said once for each time it is asked.
  case talkRefused(TalkRefusal)
}

/// The answer to the request for a talk session.
public enum TalkReply: Equatable, Sendable {
  case granted(Secret)
  /// `status`: of the HTTP answer, `nil` when there was none. `reason`: the word in its body.
  case refused(status: Int?, reason: String?)
}

/// One hub and the person's way into it. The login stays with whoever makes these closures; they may answer on any
/// thread.
public struct HubAccess {
  public typealias Ticket = (_ answered: @escaping (Secret?) -> Void) -> Void
  public typealias TalkSession = (_ camera: Int, _ renew: Secret?, _ answered: @escaping (TalkReply) -> Void) -> Void

  public let address: URL
  /// A fresh one-shot ticket, for an https address.
  public let ticket: Ticket
  /// The offer of a data channel to the hub's answer, for an http address.
  public let channel: ChannelCarrier.Ask
  public let talkSession: TalkSession

  public init(address: URL, ticket: @escaping Ticket, channel: @escaping ChannelCarrier.Ask, talkSession: @escaping TalkSession) {
    self.address = address
    self.ticket = ticket
    self.channel = channel
    self.talkSession = talkSession
  }
}

/// How a carrier is made, so that a test has its own.
public struct CarrierMakers {
  public let socket: (_ address: URL, _ ticket: Secret) -> Carrier?
  public let channel: (_ ask: @escaping ChannelCarrier.Ask) -> Carrier?

  public init(
    socket: @escaping (URL, Secret) -> Carrier?, channel: @escaping (@escaping ChannelCarrier.Ask) -> Carrier?
  ) {
    self.socket = socket
    self.channel = channel
  }

  /// `queue`: the call's own. `peer`: a data channel of the WebRTC stack, `nil` when there is none.
  public static func system(queue: DispatchQueue, peer: @escaping () -> ChannelPeer?) -> CarrierMakers {
    CarrierMakers(
      socket: { SocketCarrier(address: $0, ticket: $1, queue: queue) },
      channel: { ask in peer().map { ChannelCarrier(peer: $0, queue: queue, ask: ask) } })
  }
}

/// The time and the queue of a call.
public protocol CallClock: AnyObject {
  /// Milliseconds that go on while the phone sleeps.
  var now: Int { get }
  func after(_ ms: Int, _ run: @escaping () -> Void)
  /// On the call's queue, from any thread.
  func soon(_ run: @escaping () -> Void)
}

public final class SystemCallClock: CallClock {
  private let queue: DispatchQueue

  public init(queue: DispatchQueue) { self.queue = queue }

  /// On Darwin this monotonic clock counts the time of a sleep; the uptime of a dispatch deadline does not.
  public var now: Int { Int(clock_gettime_nsec_np(CLOCK_MONOTONIC) / 1_000_000) }

  public func after(_ ms: Int, _ run: @escaping () -> Void) {
    queue.asyncAfter(deadline: .now() + .milliseconds(ms), execute: run)
  }

  public func soon(_ run: @escaping () -> Void) { queue.async(execute: run) }
}
