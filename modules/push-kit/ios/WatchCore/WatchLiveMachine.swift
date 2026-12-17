import Foundation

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

  /// `asleep` is the hub's flag from the notification; nil is "unknown", which is never treated as asleep.
  public init(asleep: Bool?) { phase = .notStarted(asleep: asleep == true) }

  /// A tap on the tile or its pane. True when it starts (or restarts) the session, which is the explicit Live tap that
  /// may wake a battery camera. A tap while playing is the caller's (full screen); while connecting or stalled it is
  /// ignored.
  public mutating func tap() -> Bool {
    switch phase {
    case .notStarted(let asleep):
      phase = .connecting(waking: asleep)
      return true
    case .failed:
      phase = .connecting(waking: false)
      return true
    case .playing, .connecting, .stalled, .notPaired:
      return false
    }
  }

  /// The tile was left: the session is closed by the caller, the next visit starts from the poster again.
  public mutating func reset(asleep: Bool?) {
    self = WatchLiveMachine(asleep: asleep)
  }

  public mutating func handle(_ reply: WatchLiveReply, nowMs: Double) -> WatchLiveStep {
    switch reply {
    case .frame:
      phase = .playing
      lastFrameAtMs = nowMs
      reopened = false
      return .poll
    case .keepalive:
      return .poll
    case .reopen:
      guard !reopened else {
        phase = .stalled
        return .wait(seconds: WatchLiveWire.defaultRetryS)
      }
      reopened = true
      return .openSession
    case .retry(let seconds):
      if phase != .playing || stalledFor(nowMs: nowMs) { phase = .stalled }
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
    return .wait(seconds: WatchLiveWire.defaultRetryS)
  }

  /// About once a second: a playing tile that has had no picture for 5 s is stalled.
  public mutating func tick(nowMs: Double) {
    if phase == .playing, stalledFor(nowMs: nowMs) { phase = .stalled }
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

/// The live tile's words, en and it (the badge "LIVE" and the failure words come from `MediaText`).
public enum WatchLiveText {
  public enum Label: Equatable {
    case tapForLive, connecting, reconnecting, wake, waking, wakingHint, liveUnavailable, couldNotWake
    case lastPicture(seconds: Int)
  }

  public static func text(_ label: Label, preferredLanguages: [String] = Locale.preferredLanguages) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    switch (label, italian) {
    case (.tapForLive, true): return "Tocca per il live"
    case (.tapForLive, false): return "Tap for live"
    case (.connecting, true): return "Connessione"
    case (.connecting, false): return "Connecting"
    case (.reconnecting, true): return "Riconnessione"
    case (.reconnecting, false): return "Reconnecting"
    case (.wake, true): return "Tocca per svegliare e andare live"
    case (.wake, false): return "Tap to wake and go live"
    case (.waking, true): return "Riattivazione"
    case (.waking, false): return "Waking up"
    case (.wakingHint, true): return "Fino a 10 s"
    case (.wakingHint, false): return "Up to 10 s"
    case (.liveUnavailable, true): return "Live non disponibile"
    case (.liveUnavailable, false): return "Live unavailable"
    case (.couldNotWake, true): return "Non si è svegliata"
    case (.couldNotWake, false): return "Did not wake up"
    case (.lastPicture(let seconds), true): return "Ultima immagine \(seconds) s fa"
    case (.lastPicture(let seconds), false): return "Last picture \(seconds) s ago"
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
    case .notPaired: return WatchText.text(.pairWatch, preferredLanguages: preferredLanguages)
    }
  }
}
