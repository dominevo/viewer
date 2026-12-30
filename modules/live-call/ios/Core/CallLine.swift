import Foundation

/// Why a call has no line any more. The first cause wins.
public enum CallEnd: Equatable, Sendable {
  case hungUp
  /// The hub cannot send sound without pictures: it needs an update. There is no other way to fall back to.
  case hubTooOld
  /// The carrier opened, and the hub said nothing.
  case noAnswer
  case connectionLost
  /// The hub said goodbye, with its word.
  case goodbye(String)
  /// The hub did not open the sound of the camera.
  case refused(String)
  /// The sound ended at the hub.
  case ended(String)
}

public enum CallNews: Equatable, Sendable {
  /// The hub knows this phone. Nothing was opened yet.
  case ready
  case opened(hasSound: Bool, canTalk: Bool)
  /// For example `waking`, while a battery camera comes up.
  case state(String)
  case silent(reason: String)
  case talk(TalkState)
  /// The camera went away and the line stays: the sound is asked for again. No talk and no voice meanwhile.
  case reopening
  case ended(CallEnd)
}

/// What the owner of a call must do, in this order.
public enum CallEffect: Equatable, Sendable {
  case send(PageMessage)
  case sendVoice(Data)
  case closeCarrier(code: Int)
  /// Answered with `sessionGranted` or `sessionRefused`, with the `ask` it came with.
  case askTalkSession(TalkAsk)
  case renewTalkSession(Secret, TalkAsk)
  /// Everything after it is decoded with it.
  case soundConfig(SoundConfig)
  case sound(SoundFrame)
  case told(CallNews)
}

/// The whole order of one call on one carrier: the greeting while it rings, the sound from the answer on, the talk
/// from the first unmute on, and the end. Pure, like `TalkOrder`.
public struct CallLine: Sendable {
  /// A camera that went away is asked for again after so long, at most so many times until sound comes.
  static let reopenAfterMs = 1000
  static let reopenMax = 5
  /// The refusals of an `open` that a camera on its way back gives.
  private static let passing: Set = ["source-unavailable", "producer-failed", "busy", "capacity"]
  static let welcomeMaxMs = 10_000
  static let pingEveryMs = 25_000
  static let pongMaxMs = 5000

  private enum Phase { case connecting, greeting, ready, open, reopening, over }

  private let camera: Int
  private var phase = Phase.connecting
  private var isAnswered = false
  private var canTalk = false
  private var isUnmuteWaiting = false
  private var talk = TalkOrder()
  private var soundEpoch: Int?
  private var greetedMs = 0
  private var pingAtMs = 0
  /// Asked, and nothing came since.
  private var askedAliveMs: Int?
  private var pingId = 0
  /// The number of the stream that is on: each `open` takes a new one, as the hub wants it.
  private var stream = 1
  private var reopens = 0
  private var reopenAtMs = 0

  public init(camera: Int) { self.camera = camera }

  /// Messages that were not taken.
  public private(set) var skipped = 0

  // MARK: - The person

  /// Before it the hub sends no sound, and nothing is asked of the camera.
  public mutating func answer(now: Int) -> [CallEffect] {
    guard !isAnswered, phase != .over else { return [] }
    isAnswered = true
    return phase == .ready ? open() : []
  }

  public mutating func setMuted(_ muted: Bool, now: Int) -> [CallEffect] {
    guard phase == .open, canTalk else {
      isUnmuteWaiting = !muted
      return []
    }
    return told(talk.setMuted(muted, now: now))
  }

  public mutating func voice(_ frame: VoiceFrame, now: Int, waitingBytes: Int) -> [CallEffect] {
    phase == .open ? told(talk.voice(frame, now: now, waitingBytes: waitingBytes)) : []
  }

  public mutating func hangUp(now: Int) -> [CallEffect] { end(.hungUp, now: now) }

  // MARK: - The talk session, over HTTP

  public mutating func sessionGranted(_ session: Secret, ask: TalkAsk, now: Int) -> [CallEffect] {
    phase == .over ? [] : told(talk.sessionGranted(session, ask: ask, now: now))
  }

  public mutating func sessionRefused(status: Int?, reason: String?, ask: TalkAsk, now: Int) -> [CallEffect] {
    phase == .over ? [] : told(talk.sessionRefused(status: status, reason: reason, ask: ask, now: now))
  }

  // MARK: - The carrier

  public mutating func carrierOpened(now: Int) -> [CallEffect] {
    guard phase == .connecting else { return [] }
    phase = .greeting
    greetedMs = now
    return [.send(.hello)]
  }

  /// The end of this line, with nothing to send. Whoever wants the call back opens another carrier with a new
  /// `CallLine`, which begins muted.
  public mutating func carrierEnded(now: Int) -> [CallEffect] {
    guard phase != .over else { return [] }
    phase = .over
    return told(talk.lost(now: now)) + [.told(.ended(.connectionLost))]
  }

  public mutating func text(_ text: String, now: Int) -> [CallEffect] {
    guard phase != .over else { return [] }
    askedAliveMs = nil
    guard case .success(let message) = HubMessage.read(text) else {
      skipped += 1
      return []
    }
    return heard(message, now: now)
  }

  public mutating func binary(_ message: Data, now: Int) -> [CallEffect] {
    guard phase != .over else { return [] }
    askedAliveMs = nil
    guard phase == .open, case .success(let read) = MediaWire.read(message), Int(read.header.stream) == stream else {
      skipped += 1
      return []
    }
    let epoch = Int(read.header.epoch)
    switch read.header.kind {
    case .audioConfig:
      guard case .success(let config) = SoundConfig.read(read.payload) else { break }
      soundEpoch = epoch
      return [.soundConfig(config)]
    case .audioFrame where soundEpoch == epoch:
      reopens = 0
      return [
        .sound(
          SoundFrame(
            timeMs: Int(read.header.timeMs), run: Int(read.header.run), epoch: epoch,
            isAfterJump: read.header.isAfterJump, payload: read.payload))
      ]
    default: break
    }
    skipped += 1
    return []
  }

  // MARK: - Time

  /// When to call `tick`.
  public var nextMs: Int? {
    switch phase {
    case .connecting, .over: return nil
    case .greeting: return greetedMs + Self.welcomeMaxMs
    case .ready, .open: return min(askedAliveMs.map { $0 + Self.pongMaxMs } ?? pingAtMs, talk.nextMs ?? .max)
    case .reopening: return min(askedAliveMs.map { $0 + Self.pongMaxMs } ?? pingAtMs, reopenAtMs)
    }
  }

  public mutating func tick(now: Int) -> [CallEffect] {
    switch phase {
    case .connecting, .over: return []
    case .greeting: return now >= greetedMs + Self.welcomeMaxMs ? end(.noAnswer, now: now) : []
    case .ready, .open, .reopening: break
    }
    if let askedAliveMs, now >= askedAliveMs + Self.pongMaxMs { return end(.connectionLost, now: now) }
    var effects = told(talk.tick(now: now))
    if askedAliveMs == nil, now >= pingAtMs {
      pingId += 1
      pingAtMs = now + Self.pingEveryMs
      askedAliveMs = now
      effects.append(.send(.ping(id: pingId)))
    }
    if phase == .reopening, now >= reopenAtMs {
      stream += 1
      effects += open()
    }
    return effects
  }

  // MARK: -

  private mutating func heard(_ message: HubMessage, now: Int) -> [CallEffect] {
    switch message {
    case .welcome(_, let features):
      guard phase == .greeting else { return [] }
      guard features.isSuperset(of: [.sound, .soundOnly]) else { return end(.hubTooOld, now: now) }
      phase = .ready
      pingAtMs = now + Self.pingEveryMs
      return [.told(.ready)] + (isAnswered ? open() : [])
    case .bye(let reason): return end(.goodbye(reason), now: now)
    case .pong: return []
    case .opened(stream, let hasSound, let canTalk):
      guard phase == .open else { return [] }
      self.canTalk = canTalk
      // A camera with no sound is back once it is open: there is nothing more to wait for.
      if !hasSound { reopens = 0 }
      let unmutes = isUnmuteWaiting && canTalk
      isUnmuteWaiting = false
      return [.told(.opened(hasSound: hasSound, canTalk: canTalk))]
        + (unmutes ? told(talk.setMuted(false, now: now)) : [])
    case .refused(stream, "open", let reason, _):
      return reopens > 0 && Self.passing.contains(reason) ? reopen(or: .refused(reason), now: now) : end(.refused(reason), now: now)
    case .state(stream, let word): return [.told(.state(word))]
    case .ended(stream, "source-lost", false?) where phase == .open: return reopen(or: .ended("source-lost"), now: now)
    case .ended(stream, let reason, _): return end(.ended(reason), now: now)
    case .audio(stream, let isOn, let reason): return isOn ? [] : [.told(.silent(reason: reason ?? "other"))]
    case .talk(stream, let word): return told(talk.heard(word, now: now))
    default: return []
    }
  }

  /// The hub has ended the stream, and its talk with it: nothing is sent. What the old stream still says is skipped
  /// by its number.
  private mutating func reopen(or last: CallEnd, now: Int) -> [CallEffect] {
    guard reopens < Self.reopenMax else { return end(last, now: now) }
    reopens += 1
    reopenAtMs = now + Self.reopenAfterMs
    phase = .reopening
    talk = TalkOrder()
    soundEpoch = nil
    canTalk = false
    isUnmuteWaiting = false
    return [.told(.reopening)]
  }

  private mutating func open() -> [CallEffect] {
    phase = .open
    return [.send(.open(stream: stream, camera: camera))]
  }

  /// Microphone, talk, stream, connection: in this order, and once.
  private mutating func end(_ reason: CallEnd, now: Int) -> [CallEffect] {
    guard phase != .over else { return [] }
    var effects = told(reason == .connectionLost ? talk.giveUp(now: now) : talk.hangUp(now: now))
    if case .goodbye = reason {
      effects = effects.filter { $0 != .send(.talkStop(stream: stream)) }
    } else if phase != .connecting {
      if phase == .open { effects.append(.send(.close(stream: stream))) }
      effects.append(.send(.bye(reason: "normal")))
    }
    phase = .over
    return effects + [.closeCarrier(code: LiveProtocol.CloseCode.normal), .told(.ended(reason))]
  }

  private func told(_ effects: [TalkEffect]) -> [CallEffect] {
    effects.compactMap { effect in
      switch effect {
      case .askSession(let ask): return .askTalkSession(ask)
      case .renewSession(let session, let ask): return .renewTalkSession(session, ask)
      case .start(let session): return .send(.talkStart(stream: stream, session: session))
      case .stop: return .send(.talkStop(stream: stream))
      case .voice(let seq, let timeMs, let payload):
        return MediaWire.voice(seq: seq, timeMs: timeMs, stream: stream, payload: payload).map { .sendVoice($0) }
      case .told(let state): return .told(.talk(state))
      }
    }
  }
}
