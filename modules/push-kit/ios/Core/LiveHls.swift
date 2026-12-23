import Foundation

/// The live view as low-latency HLS (planning#1359): the transport a rule may pick instead of the live page, played
/// by the platform player. The hub's exchange (`live/<dlv>`) says so with `liveTransport: "hls"` and
/// `hls: {sessionPath, profile}`, next to the page it always sends, which stays the fallback.
///
/// The session plane takes the live-view token as `Authorization: Bearer`, on the hub origin the same answer named:
/// `POST <sessionPath>` opens (`{profile, intent, client}` -> `{sid, url, keepaliveMs, …}`), `PATCH ?sid=` is the
/// only thing that keeps it alive, `DELETE ?sid=` closes it. The playlist `url` holds its own credential in the
/// path, so the player sends no header; it dies with the session. Nothing here writes a URL, a host or a token
/// into a log word.
public enum LiveHls {
  /// Who is watching, as the hub's logs name it; a new session of the same client on a camera supersedes the last.
  public static let client = "nce"
  /// How long an open may go without a first picture before it falls back to the live page, seconds. A battery
  /// camera that takes longer than this to wake lands on the page, which waits for it on its own terms.
  public static let firstPictureTimeout: TimeInterval = 8
  /// Timeout of one session call, seconds. The open waits for the remux to start, so it is not a short one; a wake
  /// slower than this is a refused open (`network`) and lands on the page as well.
  public static let requestTimeout: TimeInterval = 6
  /// How long a picture that was playing may stand still (paused by the system, or waiting for media) before the
  /// view falls back to the live page, seconds.
  public static let stallTimeout: TimeInterval = 10
  /// How long a picture must keep playing after a stall before the stall is over, seconds. A player that plays for
  /// less and stops again is still in the same stall, so pause and resume cannot take turns for ever.
  public static let steadyAfter: TimeInterval = 2
  /// A pass with less life than this is renewed before HLS starts on it, when a fresh one can be had: the session
  /// ends with the token that opened it, so a pass about to expire would play for seconds and fall back.
  public static let minimumPassLife: TimeInterval = 60
  /// The session calls cannot be addressed on the hub base this phone holds: a local finding, never the hub's word.
  public static let badHubAddress = "bad-hub-address"

  static let profiles: Set<String> = ["low", "mid", "high"]
  private static let brokerPath = "/addon/stream-broker/"
  private static let idCharacters = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
  /// The hub's refusal vocabulary on these planes; any other `reason` is dropped, so a log names only these.
  private static let refusalReasons: Set<String> = [
    "revoked", "scope", "invalid", "expired", "rotated", "not-found", "session-gone", "rate-limited", "battery-asleep",
    "battery-unavailable", "source-unavailable", "producer-failed", "capacity", "bad-request",
  ]

  /// What the exchange offered: the session route of ONE camera and the stream to ask for.
  public struct Offer: Codable, Equatable {
    public let sessionPath: String
    public let profile: String

    public init(sessionPath: String, profile: String) {
      self.sessionPath = sessionPath
      self.profile = profile
    }
  }

  /// What the exchange answer asks for. `page(skipped:)` names why an HLS answer is not followed; nil when the hub
  /// did not ask for HLS at all.
  public enum Decision: Equatable {
    case page(skipped: String?)
    case hls(Offer)
  }

  /// `play` is the viewer's tap and may wake a sleeping battery camera; `glance` (the pane opened on its own) never does.
  public enum Intent: String {
    case play
    case glance
  }

  /// The session path of a camera, the only one an offer may name.
  static func sessionPath(deviceId: Int) -> String { "\(brokerPath)live-hls/\(deviceId)/session" }

  /// The offer of an exchange answer. An `hls` answer that does not name the session route of its own camera, or a
  /// stream this build does not know, is not followed: the token would go to a path the phone cannot vouch for.
  public static func decision(liveTransport: String?, sessionPath: String?, profile: String?, deviceId: Int?) -> Decision {
    guard liveTransport == "hls" else { return .page(skipped: nil) }
    guard let deviceId, deviceId > 0, let sessionPath, sessionPath == self.sessionPath(deviceId: deviceId),
      let profile, profiles.contains(profile)
    else { return .page(skipped: "bad-offer") }
    return .hls(Offer(sessionPath: sessionPath, profile: profile))
  }

  /// Everything one HLS open needs: the offer, the hub origin the exchange vouched for and the live-view token.
  public struct Target: Equatable {
    public let offer: Offer
    public let hubBase: URL
    /// The live-view token: a credential, only ever in the `Authorization` header.
    public let token: String
    public let deviceID: Int

    public init(offer: Offer, hubBase: URL, token: String, deviceID: Int) {
      self.offer = offer
      self.hubBase = hubBase
      self.token = token
      self.deviceID = deviceID
    }
  }

  public enum Route: Equatable {
    case page(skipped: String?)
    case hls(Target)
    /// The pass is about to expire: ask the hub for a fresh one, then route again.
    case refresh
  }

  /// Which transport the live pane opens. HLS needs the offer and a pass (the hub origin the control calls trust);
  /// a notification whose HLS open already fell back keeps to the page until it is replaced. The offer is checked
  /// against the pass's own camera here too, because a pass read back from the keychain was not checked by the
  /// decode. `mayRefresh`: a fresh pass can be asked for and was not already asked for this open.
  public static func route(
    _ decision: Decision, pass: LivePass?, fellBack: Bool, now: Date = Date(), mayRefresh: Bool = false
  ) -> Route {
    guard case .hls(let offer) = decision else {
      if case .page(let skipped) = decision { return .page(skipped: skipped) }
      return .page(skipped: nil)
    }
    if fellBack { return .page(skipped: "fell-back") }
    guard let pass else { return .page(skipped: "no-hub-base") }
    guard offer.sessionPath == sessionPath(deviceId: pass.deviceID), profiles.contains(offer.profile) else {
      return .page(skipped: "bad-offer")
    }
    let target = Target(offer: offer, hubBase: pass.hubBase, token: pass.shareToken, deviceID: pass.deviceID)
    guard target.url(path: offer.sessionPath) != nil else { return .page(skipped: badHubAddress) }
    if mayRefresh, pass.expiresAt.timeIntervalSince(now) < minimumPassLife { return .refresh }
    return .hls(target)
  }

  /// A sleeping battery camera refused the open: the one refusal a viewer's tap (`play`) may still turn around.
  public static func isAsleep(_ reason: String) -> Bool { reason.hasSuffix("-battery-asleep") }

  /// The hub no longer honours the live-view token (expired, or its user is gone): the live page built on the same
  /// token is as dead, so the fallback needs a fresh pass.
  public static func tokenRefused(_ reason: String) -> Bool { reason == "http-401" || reason.hasPrefix("http-401-") }

  /// An open session: the playlist the player loads and how often the keepalive goes out.
  public struct Session: Equatable {
    public let sid: String
    /// Holds the media credential in its path: never logged.
    public let playlist: URL
    public let keepalive: TimeInterval
  }

  public enum OpenResult: Equatable {
    case opened(Session)
    /// A log word: `network`, `bad-body`, or `http-<status>[-<the hub's reason>]`.
    case refused(String)
  }

  public enum Keepalive: Equatable {
    case alive
    /// The hub ended the session or refuses the token: playback is over.
    case gone(String)
    /// No answer, or a busy hub: the next one tells.
    case unknown
  }

  /// A third of what the hub allows between two keepalives, so one lost call never ends a session; 2 to 10 seconds.
  public static func keepaliveInterval(ms: Double) -> TimeInterval { min(10, max(2, ms / 3000)) }

  private struct SessionBody: Decodable {
    let sid: String
    let url: String
    let keepaliveMs: Double
  }

  private static func isID(_ value: String, length: ClosedRange<Int>) -> Bool {
    length.contains(value.count) && value.unicodeScalars.allSatisfy(idCharacters.contains)
  }

  /// `/addon/stream-broker/live-hls-media/<this camera>/<token>/index.m3u8`, nothing else: no host, no query.
  private static func isMediaPath(_ path: String, deviceId: Int) -> Bool {
    let lead = "\(brokerPath)live-hls-media/\(deviceId)/"
    let tail = "/index.m3u8"
    guard path.hasPrefix(lead), path.hasSuffix(tail), path.count > lead.count + tail.count else { return false }
    return isID(String(path.dropFirst(lead.count).dropLast(tail.count)), length: 32...64)
  }

  private static func word(status: Int, body: Data) -> String {
    var reason: String?
    if !body.isEmpty, body.count <= 4096, let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any] {
      reason = (object["reason"] as? String).flatMap { refusalReasons.contains($0) ? $0 : nil }
    }
    return reason.map { "http-\(status)-\($0)" } ?? "http-\(status)"
  }

  /// What the hub answered to the open.
  public static func opened(_ response: LiveGrant.Response, target: Target) -> OpenResult {
    guard let status = response.status else { return .refused("network") }
    guard status == 200 else { return .refused(word(status: status, body: response.body)) }
    guard let body = try? JSONDecoder().decode(SessionBody.self, from: response.body), isID(body.sid, length: 1...64),
      body.keepaliveMs > 0, isMediaPath(body.url, deviceId: target.deviceID), let playlist = target.url(path: body.url)
    else { return .refused("bad-body") }
    return .opened(Session(sid: body.sid, playlist: playlist, keepalive: keepaliveInterval(ms: body.keepaliveMs)))
  }

  /// What the hub answered to a keepalive.
  public static func keepalive(_ response: LiveGrant.Response) -> Keepalive {
    guard let status = response.status else { return .unknown }
    switch status {
    case 200: return .alive
    case 401, 403, 404, 410: return .gone(word(status: status, body: response.body))
    default: return .unknown
    }
  }
}

extension LiveHls.Target {
  /// A root-absolute hub path under the hub base (which may carry a path prefix); https only.
  func url(path: String, sid: String? = nil) -> URL? {
    guard hubBase.scheme?.lowercased() == "https", path.hasPrefix("/"), !path.hasPrefix("//") else { return nil }
    let text = hubBase.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let sid else { return URL(string: base + path) }
    guard !sid.isEmpty, sid.count <= 64, sid.unicodeScalars.allSatisfy({ $0.isASCII && (CharacterSet.alphanumerics.contains($0) || $0 == "-" || $0 == "_") })
    else { return nil }
    return URL(string: base + path + "?sid=" + sid)
  }

  private func request(_ method: String, sid: String?) -> URLRequest? {
    guard let url = url(path: offer.sessionPath, sid: sid) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: LiveHls.requestTimeout)
    request.httpMethod = method
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    return request
  }

  public func openRequest(intent: LiveHls.Intent) -> URLRequest? {
    guard var request = request("POST", sid: nil),
      let body = try? JSONSerialization.data(
        withJSONObject: ["profile": offer.profile, "intent": intent.rawValue, "client": LiveHls.client])
    else { return nil }
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = body
    return request
  }

  /// The only call that extends a session; a media fetch never does.
  public func keepaliveRequest(sid: String) -> URLRequest? { request("PATCH", sid: sid) }

  public func closeRequest(sid: String) -> URLRequest? { request("DELETE", sid: sid) }
}

/// One HLS open, from the session call to its end, as a pure machine: events in, what to do out. The view owns the
/// player, the timers and the network; this decides. It falls back at most once (`over` answers nothing), closes
/// every session it was given (one that opens after the end included), and asks for the keepalive only from the
/// first picture on.
public struct LiveHlsAttempt {
  public enum Phase: Equatable {
    case idle
    case opening
    case loading(sid: String)
    case playing(sid: String)
    case over
  }

  public enum Event: Equatable {
    case start
    case opened(LiveHls.Session)
    case refused(String)
    /// The player read the playlist.
    case playlist
    /// The player holds its first media.
    case firstPart
    case firstPicture(width: Int?, height: Int?)
    case playerFailed(String)
    /// `LiveHls.firstPictureTimeout` after the start.
    case deadline
    case keepalive(LiveHls.Keepalive)
    /// What the player is doing, whenever it changes (and again when an interruption ends).
    case playback(Playback)
    /// `LiveHls.stallTimeout` after the picture stopped, unless it moved again.
    case stallDeadline
    /// `LiveHls.steadyAfter` of unbroken playing after a stall.
    case steady
    /// The pane went away (closed, collapsed, replaced).
    case closed
  }

  /// The player's own word for its state. Nobody pauses this player: `paused` after the first picture is always the
  /// system's doing (an audio session change, a call, Siri).
  public enum Playback: Equatable {
    case playing
    case paused
    /// Wants to play and has no media to show.
    case waiting
  }

  public enum Effect: Equatable {
    /// Start the player again: it was paused and nobody asked for that.
    case resume
    /// Start the bounded wait for a picture that stopped; `stallDeadline` when it runs out.
    case armStall(after: TimeInterval)
    case disarmStall
    /// Start the wait that proves the picture is back; `steady` when it runs out.
    case armSteady(after: TimeInterval)
    case disarmSteady
    /// A line of the open timeline.
    case mark(step: String, detail: [String: String])
    case open
    case play(URL)
    case keepalive(every: TimeInterval)
    case stopKeepalive
    case close(sid: String)
    /// Let the player go: before the session is closed and before anything replaces it, so one decoder is alive.
    case releasePlayer
    /// Load what replaces the player (the caller decides: the live page, or a fresh pass first); the reason is logged.
    case fallBack(reason: String)
  }

  public private(set) var phase: Phase = .idle
  private var keepaliveEvery: TimeInterval = 0
  private var sawPlaylist = false
  private var sawFirstPart = false
  private var stalled = false
  /// Playing again inside a stall, not yet for long enough to end it.
  private var holding = false
  /// The stall's bound ran out while the picture was playing again: one more stop ends it.
  private var overdue = false

  public init() {}

  public mutating func handle(_ event: Event) -> [Effect] {
    switch (phase, event) {
    case (.idle, .start):
      phase = .opening
      return [.mark(step: "hls-session-start", detail: [:]), .open]
    case (.opening, .opened(let session)):
      phase = .loading(sid: session.sid)
      keepaliveEvery = session.keepalive
      return [.mark(step: "hls-session-end", detail: [:]), .play(session.playlist)]
    // The open answered after the end: nobody will play it, so it is closed here.
    case (.over, .opened(let session)):
      return [.close(sid: session.sid)]
    case (.opening, .refused(let reason)):
      return fallBack(reason, failed: "hls-session", at: "session", sid: nil)
    case (.opening, .deadline):
      return fallBack("timeout-session", failed: "hls-session", at: "session", sid: nil)
    case (.loading, .playlist) where !sawPlaylist:
      sawPlaylist = true
      return [.mark(step: "hls-playlist", detail: [:])]
    case (.loading, .firstPart) where !sawFirstPart:
      sawFirstPart = true
      return [.mark(step: "hls-first-part", detail: [:])]
    case (.loading(let sid), .firstPicture(let width, let height)):
      phase = .playing(sid: sid)
      var detail: [String: String] = [:]
      if let width { detail["width"] = String(width) }
      if let height { detail["height"] = String(height) }
      return [.mark(step: "first-frame", detail: detail), .keepalive(every: keepaliveEvery)]
    case (.loading(let sid), .playerFailed(let reason)):
      return fallBack(reason, failed: "hls-player", at: "player", sid: sid)
    case (.loading(let sid), .deadline):
      let reason = sawFirstPart ? "timeout-first-picture" : (sawPlaylist ? "timeout-first-part" : "timeout-playlist")
      return fallBack(reason, failed: "hls-player", at: "player", sid: sid)
    case (.playing(let sid), .playerFailed(let reason)):
      return [.stopKeepalive] + fallBack(reason, failed: "hls-player", at: "playing", sid: sid)
    // After the first picture the view is meant to play until it closes. A pause is undone at once, every time it
    // is seen; a picture that does not come back within the bound falls back like any other failure. One wait
    // covers the whole stall, however many times the player changes its mind inside it: playing again ends the
    // stall only once it has HELD for `steadyAfter`, so a player that starts and stops in turns is still bounded.
    case (.playing, .playback(.playing)):
      guard stalled, !holding else { return [] }
      holding = true
      return [.armSteady(after: LiveHls.steadyAfter)]
    case (.playing(let sid), .playback(let state)):
      var effects: [Effect] = []
      if holding {
        holding = false
        effects.append(.disarmSteady)
      }
      // The bound already ran out while it seemed to be back: it was not.
      if overdue { return effects + stallFallBack(sid) }
      if state == .paused { effects.append(.resume) }
      if !stalled {
        stalled = true
        effects.append(.armStall(after: LiveHls.stallTimeout))
      }
      return effects
    case (.playing(let sid), .stallDeadline) where stalled:
      // Playing at this very moment: it gets its chance to hold, and no second one.
      if holding {
        overdue = true
        return []
      }
      return stallFallBack(sid)
    case (.playing, .steady) where stalled && holding:
      stalled = false
      holding = false
      overdue = false
      return [.disarmStall]
    case (.playing(let sid), .keepalive(.gone(let reason))):
      // A refused token leaves the session alive on the hub until it idles out: it is closed like any other.
      return [.stopKeepalive] + fallBack(reason, failed: "hls-keepalive", at: "playing", sid: sid)
    case (.loading(let sid), .closed):
      phase = .over
      return [.close(sid: sid)]
    case (.playing(let sid), .closed):
      phase = .over
      return [.stopKeepalive, .close(sid: sid)]
    case (.opening, .closed), (.idle, .closed):
      phase = .over
      return []
    default:
      return []
    }
  }

  private mutating func stallFallBack(_ sid: String) -> [Effect] {
    [.stopKeepalive, .disarmSteady] + fallBack("timeout-stall", failed: "hls-player", at: "playing", sid: sid)
  }

  private mutating func fallBack(_ reason: String, failed step: String, at: String, sid: String?) -> [Effect] {
    phase = .over
    // The order is the contract: the player goes, then its session, and only then the page is loaded.
    var effects: [Effect] = [.mark(step: "failure", detail: ["step": step, "reason": reason]), .releasePlayer]
    if let sid { effects.append(.close(sid: sid)) }
    effects.append(.mark(step: "hls-fallback", detail: ["reason": reason, "at": at]))
    effects.append(.fallBack(reason: reason))
    return effects
  }
}
