import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The live tile of the watch (planning#1282, N2): the states the pane shows and every transition between them. The
/// poll loop and the network stay in the watch layer; this file decides what an answer means.
public enum WatchLivePhase: Equatable {
  /// Selected, nothing requested. `asleep`: a battery camera the hub said was asleep ("Tap to wake and go live").
  case notStarted(asleep: Bool)
  /// The session POST or the first frame is in flight. `waking`: a sleeping camera was asked to wake.
  case connecting(waking: Bool)
  case playing
  /// No new picture for `stallAfterMs`, or the hub asked the watch to wait: the last picture stays, dimmed.
  case stalled
  /// "Live unavailable · Tap to retry". `couldNotWake`: the camera was asked to wake and did not.
  case failed(couldNotWake: Bool)
  case notPaired
  /// The live cap was reached: the last picture stays and a tap resumes ("Tap to resume").
  case capped
}

/// What the watch layer does with the scene going inactive or active again.
public enum WatchLiveSceneAction: Equatable {
  case none
  /// Stop polling and the ticker; `closeSession` is false while something else (listening) keeps the session alive.
  case pause(closeSession: Bool)
  /// Poll again, or open a new session when the old one was closed on the way out.
  case resume(openSession: Bool)
}

/// What one answer of the live plane means to the loop.
public enum WatchLiveReply: Equatable {
  case frame(seq: Int?)
  /// 204: the picture has not changed.
  case keepalive
  /// 410: the session is gone.
  case reopen
  /// 429 / 503 capacity / 5xx: wait `afterS` seconds, then go on.
  case retry(afterS: Int)
  /// 503 `battery-asleep`: the camera sleeps (a session with `play` intent would wake it).
  case asleep
  /// 503 `battery-unavailable`, `source-unavailable`, `producer-failed`, 404, 400: nothing a retry loop fixes.
  case unavailable
  case unpaired
}

/// What the loop does next.
public enum WatchLiveStep: Equatable {
  case poll
  case openSession
  case wait(seconds: Int)
  case stop
}

public enum WatchLiveWire {
  /// No new picture for this long: the tile reads "Reconnecting" with the age of the last one.
  public static let stallAfterMs: Double = 5_000
  /// Battery bounds (planning#1343): video plays this long from the viewer's tap (time with the wrist down does not
  /// count), then the live ends and a tap resumes it.
  public static let liveCapMs: Double = 180_000
  /// Continuous failure (no frame, hub unreachable or answering retry) this long ends the live in `failed`.
  public static let retryWindowMs: Double = 30_000
  public static let defaultRetryS = 2
  public static let maxRetryS = 10
  public static let pictureWidth = 320
  public static let pictureFps = 2
  /// The hub widens a session for the full-screen view only above this zoom (the ladder's next rung).
  public static let fullScreenWidth = 480
  public static let zoomWidthThreshold = 1.5
  public static let maxZoom = 3.0

  /// A status plus the refusal the hub named, as the loop understands it.
  public static func reply(status: Int, refusal: String?, retryAfter: String?, seq: String?) -> WatchLiveReply {
    switch status {
    case 200: return .frame(seq: seq.flatMap { Int($0) })
    case 204: return .keepalive
    case 401: return .unpaired
    case 410: return .reopen
    case 429: return .retry(afterS: boundedRetry(retryAfter))
    case 503:
      switch refusal {
      case "battery-asleep": return .asleep
      case "capacity": return .retry(afterS: boundedRetry(retryAfter))
      case "battery-unavailable", "source-unavailable", "producer-failed": return .unavailable
      default: return .retry(afterS: boundedRetry(retryAfter))
      }
    case 400..<500: return .unavailable
    default: return .retry(afterS: boundedRetry(retryAfter))
    }
  }

  static func boundedRetry(_ header: String?) -> Int {
    let seconds = header.flatMap { Int($0.trimmingCharacters(in: .whitespaces)) } ?? defaultRetryS
    return min(max(seconds, 1), maxRetryS)
  }

  /// The picture width for a zoom: the 480 rung above 1.5x, else the default 320 (the hub snaps to its ladder).
  public static func width(forZoom zoom: Double) -> Int { zoom > zoomWidthThreshold ? fullScreenWidth : pictureWidth }

  public static func clampZoom(_ zoom: Double) -> Double { min(max(zoom, 1), maxZoom) }
}

public struct WatchLiveMachine: Equatable {
  public private(set) var phase: WatchLivePhase
  public private(set) var lastFrameAtMs: Double?
  private var reopened = false
  /// Video time spent in earlier stretches of this live (a wrist-down pause closes a stretch).
  private var bankedMs: Double = 0
  /// False while paused by the scene; true from a start tap until the live ends.
  private var stretchOpen = false
  private var stretchStartMs: Double = 0
  /// Since when no frame has arrived while the hub fails or asks to wait.
  private var failingSinceMs: Double?
  /// Set while paused by the scene: whether the session was closed on the way out.
  private var pausedClosedSession: Bool?

  /// `asleep` is the hub's flag from the notification; nil is "unknown", which is never treated as asleep.
  public init(asleep: Bool?) { phase = .notStarted(asleep: asleep == true) }

  /// A tap on the tile or its pane. True when it starts (or restarts) the session, which is the explicit Live tap that
  /// may wake a battery camera, and a tap on a capped or failed live. It resets the cap and the failure window. A tap
  /// while playing is the caller's (full screen); while connecting or stalled it is ignored. `nowMs` starts the cap
  /// clock.
  public mutating func tap(nowMs: Double) -> Bool {
    switch phase {
    case .notStarted(let asleep):
      phase = .connecting(waking: asleep)
    case .failed, .capped:
      phase = .connecting(waking: false)
    case .playing, .connecting, .stalled, .notPaired:
      return false
    }
    bankedMs = 0
    stretchOpen = true
    stretchStartMs = nowMs
    failingSinceMs = nil
    pausedClosedSession = nil
    reopened = false
    return true
  }

  /// The scene went inactive (wrist down) or active again. A running live pauses (the picture stays, the cap clock
  /// stops) and resumes where it was; `keepSession` is true while listening holds the hub session alive.
  public mutating func scene(active: Bool, nowMs: Double, keepSession: Bool) -> WatchLiveSceneAction {
    if !active {
      guard isRunning, stretchOpen else { return .none }
      bankedMs = elapsedMs(nowMs)
      stretchOpen = false
      pausedClosedSession = !keepSession
      return .pause(closeSession: !keepSession)
    }
    guard let closed = pausedClosedSession else { return .none }
    pausedClosedSession = nil
    stretchOpen = true
    stretchStartMs = nowMs
    failingSinceMs = nil
    if closed { phase = .connecting(waking: false) }
    return .resume(openSession: closed)
  }

  /// Listening ended while the live was paused with its session kept: the session is not needed any more. True when
  /// the caller must close it (the resume then reopens).
  public mutating func sessionNoLongerKept() -> Bool {
    guard pausedClosedSession == false else { return false }
    pausedClosedSession = true
    return true
  }

  /// The tile was left: the session is closed by the caller, the next visit starts from the poster again.
  public mutating func reset(asleep: Bool?) {
    self = WatchLiveMachine(asleep: asleep)
  }

  public mutating func handle(_ reply: WatchLiveReply, nowMs: Double) -> WatchLiveStep {
    enforce(apply(reply, nowMs: nowMs), nowMs: nowMs)
  }

  private mutating func apply(_ reply: WatchLiveReply, nowMs: Double) -> WatchLiveStep {
    switch reply {
    case .frame:
      phase = .playing
      lastFrameAtMs = nowMs
      reopened = false
      failingSinceMs = nil
      return .poll
    case .keepalive:
      failingSinceMs = nil
      return .poll
    case .reopen:
      guard !reopened else {
        phase = .stalled
        failingSinceMs = failingSinceMs ?? nowMs
        return .wait(seconds: WatchLiveWire.defaultRetryS)
      }
      reopened = true
      return .openSession
    case .retry(let seconds):
      if phase != .playing || stalledFor(nowMs: nowMs) { phase = .stalled }
      failingSinceMs = failingSinceMs ?? nowMs
      return .wait(seconds: seconds)
    case .asleep:
      phase = .notStarted(asleep: true)
      return .stop
    case .unavailable:
      var woke = false
      if case .connecting(let waking) = phase { woke = waking }
      phase = .failed(couldNotWake: woke)
      return .stop
    case .unpaired:
      phase = .notPaired
      return .stop
    }
  }

  /// No answer at all (offline): the picture holds, and the loop tries again.
  public mutating func unreachable(nowMs: Double) -> WatchLiveStep {
    if phase != .playing || stalledFor(nowMs: nowMs) { phase = .stalled }
    failingSinceMs = failingSinceMs ?? nowMs
    return enforce(.wait(seconds: WatchLiveWire.defaultRetryS), nowMs: nowMs)
  }

  /// About once a second: a playing tile that has had no picture for 5 s is stalled. `.stop` means the live cap or the
  /// retry window ran out (the phase says which): the caller halts the loop and closes the session.
  @discardableResult
  public mutating func tick(nowMs: Double) -> WatchLiveStep {
    guard isRunning, stretchOpen else { return .poll }
    if phase == .playing, stalledFor(nowMs: nowMs) {
      phase = .stalled
      failingSinceMs = failingSinceMs ?? nowMs
    }
    return enforce(.poll, nowMs: nowMs)
  }

  private var isRunning: Bool {
    switch phase {
    case .connecting, .playing, .stalled: return true
    case .notStarted, .failed, .notPaired, .capped: return false
    }
  }

  private func elapsedMs(_ nowMs: Double) -> Double {
    bankedMs + (stretchOpen ? max(nowMs - stretchStartMs, 0) : 0)
  }

  /// The two bounds: video time past the cap ends the live resumable; a failure window past its limit ends it failed.
  private mutating func enforce(_ step: WatchLiveStep, nowMs: Double) -> WatchLiveStep {
    guard step != .stop, isRunning, stretchOpen else { return step }
    if elapsedMs(nowMs) >= WatchLiveWire.liveCapMs {
      phase = .capped
      return .stop
    }
    if let since = failingSinceMs, nowMs - since >= WatchLiveWire.retryWindowMs {
      phase = .failed(couldNotWake: false)
      return .stop
    }
    return step
  }

  /// Seconds since the last picture, for "Last picture 8 s ago"; nil when none arrived.
  public func frameAgeSeconds(nowMs: Double) -> Int? {
    lastFrameAtMs.map { max(Int((nowMs - $0) / 1000), 0) }
  }

  private func stalledFor(nowMs: Double) -> Bool {
    guard let last = lastFrameAtMs else { return true }
    return nowMs - last >= WatchLiveWire.stallAfterMs
  }
}

/// The live tile's words (the badge "LIVE" and the failure words come from `MediaText`).
public enum WatchLiveText {
  public enum Label: Equatable {
    case tapForLive, connecting, reconnecting, wake, waking, wakingHint, liveUnavailable, couldNotWake
    case lastPicture(seconds: Int)
    case tapToResume, back, resetZoom
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    func t(_ key: String, _ values: [String: String] = [:]) -> String {
      NativeText.text(key, values, preferredLanguages: preferredLanguages)
    }
    switch label {
    case .tapForLive: return t("watch.live.tapForLive")
    case .connecting: return t("watch.common.connecting")
    case .reconnecting: return t("watch.live.reconnecting")
    case .wake: return t("watch.live.wake")
    case .waking: return t("watch.live.waking")
    case .wakingHint: return t("watch.live.wakingHint")
    case .liveUnavailable: return t("watch.live.liveUnavailable")
    case .couldNotWake: return t("watch.live.couldNotWake")
    case .lastPicture(let seconds): return t("watch.live.lastPicture", ["seconds": String(seconds)])
    case .tapToResume: return t("watch.live.tapToResume")
    case .back: return t("watch.live.back")
    case .resetZoom: return t("watch.live.resetZoom")
    }
  }

  /// The words over the pane for a phase, or nil while frames play.
  public static func notice(
    for phase: WatchLivePhase, ageSeconds: Int? = nil, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String? {
    func t(_ label: Label) -> String { text(label, preferredLanguages: preferredLanguages) }
    switch phase {
    case .notStarted(let asleep): return asleep ? t(.wake) : t(.tapForLive)
    case .connecting(let waking): return waking ? "\(t(.waking)) · \(t(.wakingHint))" : t(.connecting)
    case .playing: return nil
    case .stalled: return ageSeconds.map { "\(t(.reconnecting)) · \(t(.lastPicture(seconds: $0)))" } ?? t(.reconnecting)
    case .failed(let couldNotWake):
      let tapToRetry = WatchText.text(.tapToRetry, preferredLanguages: preferredLanguages)
      return "\(couldNotWake ? t(.couldNotWake) : t(.liveUnavailable)) · \(tapToRetry)"
    case .capped: return t(.tapToResume)
    case .notPaired: return WatchText.text(.pairWatch, preferredLanguages: preferredLanguages)
    }
  }
}
