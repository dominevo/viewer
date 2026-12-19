import Foundation

/// Why a talk or a listen is over, as the screen words it.
public enum WalkieEnd: Equatable {
  case refused(WalkieRefusal)
  /// `walkieStart` got no usable answer.
  case failed(String)
  /// The speaker let go (the hub sent `ended`).
  case remoteEnded
  /// The hub revoked the session (the device was removed) or no longer honours the listen token (401/403): over for
  /// good, announced without a notice and never retried.
  case revoked
  case listenFailed(String)
  case sendFailed(String)
}

public enum WalkiePhase: Equatable {
  case idle
  /// The button is down and the floor is being asked for. `releasedEarly`: the finger already lifted.
  case requesting(WalkieTarget, releasedEarly: Bool)
  case talking(WalkieSession)
  case receiving(WalkieIncoming)
  case ended(WalkieEnd)
}

public enum WalkieEvent: Equatable {
  case press(WalkieTarget)
  case release
  case started(WalkieStart)
  case incoming(WalkieIncoming)
  /// The hub's `ended`, with its reason.
  case listenEnded(reason: WalkieEndReason = .released)
  case listenFailed(String)
  /// The listen socket was refused with this HTTP status.
  case listenRejected(status: Int)
  case sendFailed(String)
  /// The send socket was refused with this HTTP status (409: a second sender on the session).
  case sendRejected(status: Int)
  case setDoNotDisturb(Bool)
  /// The screen showed the end; back to idle.
  case acknowledge
  /// Everything stops now (sign-out, the app is going away).
  case abort
}

/// What the platform layer must do. `drop` is not an action: it is a refusal or a discard, and the platform logs it.
public enum WalkieEffect: Equatable {
  case startTalk(WalkieTarget)
  /// Open the send socket and the microphone.
  case beginStreaming(WalkieSession)
  case stopStreaming(sessionId: String)
  case openListen(WalkieIncoming)
  /// The speaker finished: what is queued plays out, then the playback stops.
  case finishListen
  /// Stop at once.
  case closeListen
  case drop(String)
}

/// The floor of one device, half duplex: it talks, or it listens, never both. Pure: the platform feeds events in and
/// performs the effects that come out. The hub holds the real floor of a target; this is the device's view of it.
public struct WalkieFloor: Equatable {
  public private(set) var phase: WalkiePhase = .idle
  public private(set) var doNotDisturb: Bool

  public init(doNotDisturb: Bool = false) { self.doNotDisturb = doNotDisturb }

  public var isBusy: Bool {
    switch phase {
    case .requesting, .talking, .receiving: return true
    case .idle, .ended: return false
    }
  }

  public mutating func handle(_ event: WalkieEvent) -> [WalkieEffect] {
    switch event {
    case .press(let target): return press(target)
    case .release: return release()
    case .started(let result): return started(result)
    case .incoming(let voice): return receive(voice)
    case .listenEnded(let reason):
      guard case .receiving = phase else { return [.drop("listen ended while not receiving")] }
      // A revoked session has nothing left to play out: stop at once.
      if reason == .revoked {
        phase = .ended(.revoked)
        return [.closeListen]
      }
      phase = .ended(.remoteEnded)
      return [.finishListen]
    case .listenFailed(let why):
      guard case .receiving = phase else { return [.drop("listen failed while not receiving: \(why)")] }
      phase = .ended(.listenFailed(why))
      return [.closeListen, .drop("listen failed: \(why)")]
    case .listenRejected(let status):
      guard case .receiving = phase else { return [.drop("listen rejected (\(status)) while not receiving")] }
      // The token the wake handed out is no longer honoured (the wake was not `woken`, or the session is gone):
      // one quiet end, no second attempt.
      if status == 401 || status == 403 {
        phase = .ended(.revoked)
        return [.closeListen, .drop("listen token revoked (\(status))")]
      }
      phase = .ended(.listenFailed("status \(status)"))
      return [.closeListen, .drop("listen rejected: status \(status)")]
    case .sendFailed(let why):
      guard case .talking(let session) = phase else { return [.drop("send failed while not talking: \(why)")] }
      phase = .ended(.sendFailed(why))
      return [.stopStreaming(sessionId: session.sessionId), .drop("send failed: \(why)")]
    case .sendRejected(let status):
      guard case .talking(let session) = phase else { return [.drop("send rejected (\(status)) while not talking")] }
      // 409: another sender already holds this session's /send. Shown as busy; the next press is the user's.
      phase = status == 409 ? .ended(.refused(.busy)) : .ended(.sendFailed("status \(status)"))
      return [.stopStreaming(sessionId: session.sessionId), .drop("send rejected: status \(status)")]
    case .setDoNotDisturb(let enabled):
      doNotDisturb = enabled
      return []
    case .acknowledge:
      if case .ended = phase { phase = .idle }
      return []
    case .abort: return abort()
    }
  }

  private mutating func press(_ target: WalkieTarget) -> [WalkieEffect] {
    switch phase {
    case .idle, .ended:
      phase = .requesting(target, releasedEarly: false)
      return [.startTalk(target)]
    case .requesting, .talking: return [.drop("press while already talking")]
    case .receiving: return [.drop("press while receiving: half duplex")]
    }
  }

  private mutating func release() -> [WalkieEffect] {
    switch phase {
    case .requesting(let target, _):
      phase = .requesting(target, releasedEarly: true)
      return []
    case .talking(let session):
      phase = .idle
      return [.stopStreaming(sessionId: session.sessionId)]
    default: return []
    }
  }

  private mutating func started(_ result: WalkieStart) -> [WalkieEffect] {
    guard case .requesting(_, let releasedEarly) = phase else {
      return [.drop("start result while not requesting")]
    }
    switch result {
    case .started(let session):
      if releasedEarly {
        phase = .idle
        return [.drop("released before the floor was granted")]
      }
      phase = .talking(session)
      return [.beginStreaming(session)]
    case .refused(let refusal):
      phase = .ended(.refused(refusal))
      return [.drop("walkieStart refused: \(refusal)")]
    case .failed(let why):
      phase = .ended(.failed(why))
      return [.drop("walkieStart failed: \(why)")]
    }
  }

  private mutating func receive(_ voice: WalkieIncoming) -> [WalkieEffect] {
    guard !doNotDisturb else { return [.drop("incoming voice refused: do not disturb")] }
    switch phase {
    case .idle, .ended:
      phase = .receiving(voice)
      return [.openListen(voice)]
    case .requesting, .talking: return [.drop("incoming voice refused: this device holds the floor")]
    case .receiving(let current):
      let why = current.sessionId == voice.sessionId
        ? "duplicate push for the live session" : "incoming voice refused: already listening to another session"
      return [.drop(why)]
    }
  }

  private mutating func abort() -> [WalkieEffect] {
    defer { phase = .idle }
    switch phase {
    case .talking(let session): return [.stopStreaming(sessionId: session.sessionId)]
    case .receiving: return [.closeListen]
    // The speaker's tail may still be playing (the end waits for it); an abort must not leave the engine and the
    // socket waiting for a drain that no longer comes. Closing is idempotent.
    case .ended: return [.closeListen]
    default: return []
    }
  }
}
