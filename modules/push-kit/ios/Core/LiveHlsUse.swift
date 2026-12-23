import Foundation

/// What ONE notification has decided about its low-latency HLS live view (planning#1359), apart from the views so
/// each rule has a spec: which intent an open carries, whether a fallback ends HLS for the notification, and what
/// replaces the player. A new notification starts a new one.
public struct LiveHlsUse {
  /// What replaces the player after a fallback. The player and its session are already released when this is read.
  public enum Next: Equatable {
    /// The live page of the same exchange answer.
    case page
    /// The token is dead, and the page was built on it: ask the hub for a fresh pass (never the cached one), then
    /// load that page.
    case freshPage
    /// Open the live view again, now with the viewer's intent.
    case reopen
  }

  /// HLS gave way to the page: it is not tried again until another notification is shown.
  public private(set) var latched = false
  /// The viewer tapped the live tile of this notification. Kept for every later open of it, so a pane redrawn after
  /// the tap (a poster arriving, a second tap) still opens as the viewer's.
  public private(set) var viewerAsked = false
  private var asleepOnGlance = false
  private var askedFresh = false

  public init() {}

  /// `play` may wake a sleeping battery camera and is only ever the viewer's tap; a pane that opened on its own is
  /// a `glance`.
  public var intent: LiveHls.Intent { viewerAsked ? .play : .glance }

  /// The viewer tapped the live tile. True when the live view must be opened again: the pane had opened on its own,
  /// the camera was asleep and a glance never wakes it, so this tap is the first open that may.
  public mutating func tapped() -> Bool {
    viewerAsked = true
    guard asleepOnGlance else { return false }
    asleepOnGlance = false
    return true
  }

  /// An HLS open of this notification fell back. `intent` is the one THAT open carried.
  public mutating func fellBack(reason: String, intent: LiveHls.Intent) -> Next {
    if intent == .glance, LiveHls.isAsleep(reason) {
      // Nothing was tried that the viewer asked for: HLS stays available to the tap. A tap that came while the
      // glance was still open is honoured now.
      if viewerAsked { return .reopen }
      asleepOnGlance = true
      return .page
    }
    latched = true
    return LiveHls.tokenRefused(reason) ? .freshPage : .page
  }

  /// Which transport the live pane opens now. `canAskFresh`: the notification has a grant to exchange again. A
  /// fresh pass is asked for at most once per notification, so a hub that keeps answering short passes cannot loop.
  public mutating func route(_ decision: LiveHls.Decision, pass: LivePass?, now: Date, canAskFresh: Bool) -> LiveHls.Route {
    let route = LiveHls.route(decision, pass: pass, fellBack: latched, now: now, mayRefresh: canAskFresh && !askedFresh)
    if route == .refresh { askedFresh = true }
    return route
  }
}

extension LiveHls {
  /// One log line of the HLS live view: its level, and the camera every line about a device is tagged with.
  public struct LogLine: Equatable {
    public enum Level: Equatable { case info, warning }
    public let level: Level
    public let message: String
    public let deviceId: Int
  }

  /// The closing DELETE answered. A 2xx is the normal end; anything else leaves the session to idle out on the hub.
  public static func closeLine(status: Int?, deviceId: Int) -> LogLine {
    let ok = status.map { (200..<300).contains($0) } ?? false
    return LogLine(
      level: ok ? .info : .warning,
      message: "live hls session close answered: \(status.map(String.init) ?? "network")", deviceId: deviceId)
  }

  /// A glance at a sleeping camera is refused by design; every other fallback is a failure someone will look for.
  public static func fallBackLine(reason: String, intent: Intent, deviceId: Int) -> LogLine {
    LogLine(
      level: intent == .glance && isAsleep(reason) ? .info : .warning,
      message: "live hls fell back to the live page: \(reason)", deviceId: deviceId)
  }

  public static func soundLine(muted: Bool, deviceId: Int) -> LogLine {
    LogLine(level: .info, message: "live hls sound \(muted ? "muted" : "unmuted")", deviceId: deviceId)
  }

  /// The session could not be made audible (no route, or the session was refused): the player stays muted.
  public static func soundRefusedLine(deviceId: Int) -> LogLine {
    LogLine(level: .warning, message: "live hls sound not started: no audio session", deviceId: deviceId)
  }
}
