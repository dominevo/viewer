import Foundation

/// Why a talk did not begin.
public enum TalkRefusal: String, Equatable, Sendable {
  /// Somebody else talks through this camera.
  case busy
  /// The camera has no speaker the hub can use.
  case camera
  case cameraAsleep = "camera-asleep"
  case noRight = "no-right"
  case noAnswer = "no-answer"
  case failed
}

public enum TalkEnd: String, Equatable, Sendable {
  case hungUp = "hung-up"
  case silence
  case timeLimit = "time-limit"
  case sessionLost = "session-lost"
  case noRight = "no-right"
  case connectionLost = "connection-lost"
  case failed
}

public enum TalkState: Equatable, Sendable {
  case asking
  case talking
  case refused(TalkRefusal)
  case ended(TalkEnd)
}

/// One request for a talk session. Its reply hands it back, so a late one is not taken for a later talk, of this
/// `TalkOrder` or of another one.
public struct TalkAsk: Hashable, Sendable {
  let talk: UUID
  /// Counts from 1 in each `TalkOrder`.
  public let number: Int
}

/// What the owner of a talk must do, in this order.
public enum TalkEffect: Equatable, Sendable {
  /// Ask the hub over HTTP for a talk session, and answer with `sessionGranted` or `sessionRefused`.
  case askSession(TalkAsk)
  /// The same request once more, with the number of the session.
  case renewSession(Secret, TalkAsk)
  case start(Secret)
  case stop
  case voice(seq: Int, timeMs: Int, payload: [UInt8])
  case told(TalkState)
}

/// One stream's talk, from the first unmute to its end. It holds no clock and no timer: every call says what time it
/// is, and `nextMs` when to call `tick`.
public struct TalkOrder: Sendable {
  /// The hub gives the camera about so long to wake up and to open its speaker.
  static let sessionMaxMs = 20_000
  static let hubWordMaxMs = 5000
  /// From one request to the next: the hub ends a session 30 s after the last one came in.
  static let renewEveryMs = 15_000
  static let renewAgainMs = 4000
  static let renewMaxMs = 8000

  private enum Phase { case idle, session, asked, talking }

  private var phase = Phase.idle
  private var session: Secret?
  /// Of the phase it is in.
  private var phaseMs = 0
  /// The time of a voice counts from `talk.start`.
  private var startMs = 0
  private var requestMs: Int?
  private var renewAtMs: Int?
  private var seq = 0
  private var window = VoiceWindow()
  /// Talks this side stopped and the hub has not ended yet: its words belong to them, not to the next one.
  private var owed = 0
  private let id = UUID()
  private var asks = 0
  /// The request that is on its way for the talk that is on. A reply to any other is to a retired one.
  private var ask: TalkAsk?
  /// Requests for a new session that had no reply. A session that one of them still brings has to be given back.
  private var opening: Set<TalkAsk> = []

  public private(set) var isMuted = true

  public init() {}

  public var isTalking: Bool { phase == .talking }

  // MARK: - The person

  /// The first unmute opens the talk. A later mute keeps it, and the visitor hears silence.
  public mutating func setMuted(_ muted: Bool, now: Int) -> [TalkEffect] {
    isMuted = muted
    guard !muted, phase == .idle else { return [] }
    enter(.session, now: now)
    let ask = request(now: now)
    opening.insert(ask)
    return [.told(.asking), .askSession(ask)]
  }

  public mutating func hangUp(now: Int) -> [TalkEffect] { phase == .idle ? [] : over(.ended(.hungUp), now: now) }

  /// The line is given up as dead: a stop is still sent, in case it arrives, and the talk was lost, not hung up.
  public mutating func giveUp(now: Int) -> [TalkEffect] {
    phase == .idle ? [] : over(.ended(.connectionLost), now: now)
  }

  /// The carrier is gone: there is nothing to send on, and the hub ends what it had by itself.
  public mutating func lost(now: Int) -> [TalkEffect] { hubOver(.ended(.connectionLost), now: now) }

  /// The microphone gives frames for as long as the talk is on, muted too: the hub ends a talk that says nothing.
  public mutating func voice(_ frame: VoiceFrame, now: Int, waitingBytes: Int) -> [TalkEffect] {
    guard phase == .talking else { return [] }
    if window.isUnheard(now: now) { return over(.ended(.connectionLost), now: now) }
    guard now - frame.spokenAtMs <= VoiceRate.lateMaxMs, window.mayGo(now: now, waitingBytes: waitingBytes) else {
      return []
    }
    let payload = isMuted ? frame.payload.map { _ in MuLaw.silence } : frame.payload
    defer { seq += 1 }
    window.sent(seq: seq, now: now)
    return [.voice(seq: seq, timeMs: max(0, frame.spokenAtMs - startMs), payload: payload)]
  }

  // MARK: - The hub

  public mutating func sessionGranted(_ granted: Secret, ask reply: TalkAsk, now: Int) -> [TalkEffect] {
    let isNewSession = opening.remove(reply) != nil
    guard reply == ask else {
      // Nobody wants it any more. A stream that carries no talk takes it and ends it.
      guard isNewSession, phase == .idle else { return [] }
      owed += 1
      return [.start(granted), .stop]
    }
    let askedMs = requestMs ?? now
    ask = nil
    requestMs = nil
    switch phase {
    case .idle: return []
    case .session:
      session = granted
      startMs = now
      seq = 0
      window = VoiceWindow()
      renewAtMs = askedMs + Self.renewEveryMs
      enter(.asked, now: now)
      return [.start(granted)]
    case .asked, .talking:
      renewAtMs = askedMs + Self.renewEveryMs
      return []
    }
  }

  /// `status`: of the HTTP answer, `nil` when there was none. `reason`: the word in its body.
  public mutating func sessionRefused(status: Int?, reason: String?, ask reply: TalkAsk, now: Int) -> [TalkEffect] {
    opening.remove(reply)
    guard reply == ask else { return [] }
    ask = nil
    requestMs = nil
    switch phase {
    case .idle: return []
    case .session: return over(.refused(Self.refusal(status: status, reason: reason)), now: now)
    case .asked, .talking:
      if let status, (400..<500).contains(status), status != 408, status != 429 {
        let isNoRight = reason != "session-gone" && [401, 403, 404].contains(status)
        return over(.ended(isNoRight ? .noRight : .sessionLost), now: now)
      }
      renewAtMs = now + Self.renewAgainMs
      return []
    }
  }

  public mutating func heard(_ word: TalkWord, now: Int) -> [TalkEffect] {
    if owed > 0 {
      switch word {
      case .started, .heard: break
      case .refused, .ended: owed -= 1
      }
      return []
    }
    switch word {
    case .started:
      guard phase == .asked else { return [] }
      enter(.talking, now: now)
      return [.told(.talking)]
    case .heard(let seq):
      window.confirmed(seq: seq)
      return []
    case .refused(let reason): return hubOver(.refused(Self.refusal(status: nil, reason: reason)), now: now)
    case .ended(let reason): return hubOver(.ended(Self.end(of: reason)), now: now)
    }
  }

  // MARK: - Time

  public var nextMs: Int? {
    switch phase {
    case .idle: return nil
    case .session: return phaseMs + Self.sessionMaxMs
    case .asked: return min(phaseMs + Self.hubWordMaxMs, renewMs ?? .max)
    case .talking: return renewMs
    }
  }

  public mutating func tick(now: Int) -> [TalkEffect] {
    if phase == .session, now >= phaseMs + Self.sessionMaxMs { return over(.refused(.noAnswer), now: now) }
    if phase == .asked, now >= phaseMs + Self.hubWordMaxMs { return over(.refused(.noAnswer), now: now) }
    guard phase == .asked || phase == .talking, let renewMs, now >= renewMs, let session else { return [] }
    if requestMs != nil {
      ask = nil
      requestMs = nil
      renewAtMs = now + Self.renewAgainMs
      return []
    }
    return [.renewSession(session, request(now: now))]
  }

  /// When the next request goes, or when the one on its way counts as lost.
  private var renewMs: Int? { requestMs.map { $0 + Self.renewMaxMs } ?? renewAtMs }

  private mutating func request(now: Int) -> TalkAsk {
    asks += 1
    let next = TalkAsk(talk: id, number: asks)
    ask = next
    requestMs = now
    return next
  }

  // MARK: - The end

  private mutating func enter(_ next: Phase, now: Int) {
    phase = next
    phaseMs = now
  }

  /// This side ends it.
  private mutating func over(_ state: TalkState, now: Int) -> [TalkEffect] {
    let isWithHub = phase == .asked || phase == .talking
    if isWithHub { owed += 1 }
    return (isWithHub ? [.stop] : []) + hubOver(state, now: now)
  }

  private mutating func hubOver(_ state: TalkState, now: Int) -> [TalkEffect] {
    guard phase != .idle else { return [] }
    enter(.idle, now: now)
    session = nil
    ask = nil
    requestMs = nil
    renewAtMs = nil
    isMuted = true
    return [.told(state)]
  }

  private static func refusal(status: Int?, reason: String?) -> TalkRefusal {
    if status == 409 { return .busy }
    switch reason {
    case "busy": return .busy
    case "talk-unsupported": return .camera
    case "battery-asleep", "battery-unavailable": return .cameraAsleep
    case "not-found", "scope", "revoked": return .noRight
    case "session-gone": return .failed
    default: break
    }
    if let status { return [401, 403, 404].contains(status) ? .noRight : .failed }
    return reason == nil ? .noAnswer : .failed
  }

  private static func end(of reason: String) -> TalkEnd {
    switch reason {
    case "silence": return .silence
    case "time-limit": return .timeLimit
    case "session-gone": return .sessionLost
    case "access-changed": return .noRight
    default: return .failed
    }
  }
}
