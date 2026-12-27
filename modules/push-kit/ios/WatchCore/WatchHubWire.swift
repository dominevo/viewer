import Foundation

#if canImport(PushKitCore)
  import PushKitCore
#endif

/// The pure half of the watch's own hub credential (planning#1282, watch v1 step S1): the shapes the hub answers, the
/// requests the watch sends and the decisions taken on the answers. No network, no keychain, no UI: the same file
/// compiles into the watch target and into `swift test`.
///
/// Every timestamp on the wire is epoch milliseconds.

/// The watch's bearer token, when it ends and when to ask for the next.
public struct WatchCredential: Codable, Equatable {
  public let token: String
  public let expiresAt: Double
  public let refreshAfter: Double

  public init(token: String, expiresAt: Double, refreshAfter: Double) {
    self.token = token
    self.expiresAt = expiresAt
    self.refreshAfter = refreshAfter
  }

  /// The hub asks the watch to refresh from `refreshAfter` on.
  public func refreshDue(nowMs: Double) -> Bool { nowMs >= refreshAfter }
  public func expired(nowMs: Double) -> Bool { nowMs >= expiresAt }
}

public struct WatchMediaBase: Codable, Equatable {
  public let `public`: String?
  public let local: String?

  public init(public: String?, local: String?) {
    self.public = `public`
    self.local = local
  }
}

/// What the watch keeps after a successful pairing. One keychain item.
public struct WatchPairingRecord: Codable, Equatable {
  public let deviceId: Int
  public let hubId: String
  public let hubName: String
  /// The hub address the grant was redeemed at: the first one the live calls try.
  public let hubBase: String
  public let mediaBase: WatchMediaBase
  public var credential: WatchCredential
  /// The id the phone knows this hub by (the grant's `hubKey`): how the phone's favourites and its "forget this hub"
  /// find this record. Nil when the phone did not name one.
  public var phoneKey: String?

  public init(
    deviceId: Int, hubId: String, hubName: String, hubBase: String, mediaBase: WatchMediaBase,
    credential: WatchCredential, phoneKey: String? = nil
  ) {
    self.deviceId = deviceId
    self.hubId = hubId
    self.hubName = hubName
    self.hubBase = hubBase
    self.mediaBase = mediaBase
    self.credential = credential
    self.phoneKey = phoneKey
  }

  /// Where a live call is tried, in order, each once: the address that paired, then the advertised ones.
  public var liveBases: [String] {
    var seen = Set<String>()
    return [hubBase, mediaBase.local, mediaBase.public].compactMap { $0 }.filter { seen.insert($0).inserted }
  }
}

/// What the watch tells the phone about its pairing (planning#1242), as the application context: the latest state wins.
/// A flag and the hub address the credential belongs to; never the token, the device id or anything of the credential.
public enum WatchPairingReport {
  public static let kind = "watch-pair-state"

  /// `hubBase` is the active hub's address; `hubBases` every paired hub's, so the phone pairs a hub that is not listed.
  public static func body(_ book: WatchPairingBook) -> [String: Any] {
    // Not about the pairing: this app draws the mute durations itself, so the phone may group them, and sets the
    // system's list itself, so the phone may send a category without buttons (`WatchMuteFact`).
    var body: [String: Any] = ["kind": kind, "paired": book.active != nil, WatchMuteFact.reportKey: true, WatchMuteFact.buttonsKey: true]
    if let active = book.active { body["hubBase"] = active.hubBase }
    body["hubBases"] = book.records.map(\.hubBase)
    // Held, but the phone's id for the hub is not known: the phone pairs that hub once more so the watch learns it.
    body["unkeyedHubBases"] = book.records.filter { $0.phoneKey == nil }.map(\.hubBase)
    return body
  }
}

/// The grant the phone hands over, from the property list WatchConnectivity delivers.
public struct WatchPairingGrant: Equatable {
  public static let kind = "watch-pair"
  public let pairingId: String
  public let grant: String
  public let hubs: [String]
  public let name: String
  /// The phone's own id for the hub being paired; nil from a phone that sends none.
  public let hubKey: String?

  public init?(_ body: [String: Any]) {
    guard body["kind"] as? String == Self.kind, let pairingId = body["pairingId"] as? String, !pairingId.isEmpty,
      let grant = body["grant"] as? String, grant.hasPrefix("dwp_")
    else { return nil }
    let hubs = (body["hubs"] as? [String] ?? []).filter { WatchHubWire.hubURL($0) != nil }
    guard !hubs.isEmpty else { return nil }
    self.pairingId = pairingId
    self.grant = grant
    self.hubs = hubs
    self.hubKey = (body["hubKey"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(120)) }
    self.name = (body["name"] as? String).flatMap { $0.isEmpty ? nil : String($0.prefix(120)) } ?? "Apple Watch"
  }
}

public struct WatchPairAnswer: Equatable {
  public let deviceId: Int
  public let credential: WatchCredential
  public let hubId: String
  public let hubName: String
  public let mediaBase: WatchMediaBase
}

public enum WatchCredentialAnswer: Equatable {
  case unchanged(expiresAt: Double)
  case rotated(WatchCredential)
}

public enum WatchReportAnswer: Equatable {
  case accepted
  case tooSoon
  case refused(String)
}

/// One live session as the hub opened it. The snapped width and rate are what the picture is served at.
public struct WatchLiveSession: Equatable {
  public let sid: String
  public let w: Int
  public let fps: Int
  public let keepaliveMs: Int
  public let pollMs: Int
  /// The camera's live audio (`audio.url`), absent when it has no audio track or is hosted by an agent. The URL carries
  /// a credential in its path: resolve it with `WatchHubWire.audioURL`, never log it (`redactedAudio`).
  public let audioURL: String?
  /// The camera can be talked to (an intercom binding, the hub's own rule): a mic is drawn only when true. A hub that
  /// sends no flag is `false`.
  public let talk: Bool
}

/// A refusal body of the live plane (`X-Live-Refusal`, JSON `{reason}`).
public struct WatchLiveRefusal: Equatable {
  public let reason: String
  public let retryAfterS: Int?
}

/// How one credential refresh ended, as the callers see it.
public enum WatchRefreshOutcome: Equatable {
  /// The held credential is usable (refreshed now, not due, or refreshed by someone else meanwhile).
  case refreshed
  /// No answer or an answer that is no verdict (network, 5xx, undecodable): keep the record, try later.
  case transientFailure
  /// The hub refused the credential: the watch is no longer paired.
  case unpaired
}

/// What the hub's answer to one `/watch/credential` call means for the record.
public enum WatchRefreshStep: Equatable {
  /// Store the answer.
  case apply
  /// The record changed while the call was in flight: another refresh won, drop this answer, unpair nothing.
  case superseded
  case transient
  case unpair
}

/// What a Bearer call's status means for the credential.
public enum WatchBearerVerdict: Equatable {
  case ok
  /// 401 `rotated`: the call carried an old token. Retry once with the newer one if the keychain holds it, else unpair.
  case staleToken
  /// Any other 401 (`expired`, `revoked`, `scope`, `invalid`, unknown): the watch must be paired again. There is no
  /// refresh-and-retry: the refresh authenticates with the same token and would be refused the same way.
  case unpaired
  /// Any 401 on the controls plane, whatever reason it states: retry once with the freshest held token, then give up on the
  /// call. The watch stays paired; unpairing is the live plane's decision.
  case rejected
  /// Anything else (403 scope, 404, 410, 429, 503, 5xx): not a credential matter.
  case other
}

/// Whether a refused Bearer call may end the pairing. `live` is the live data plane, whose stated reason (`X-Live-Refusal`)
/// decides it. `controls` is every call whose 401 speaks of that call alone: tRPC, which states no reason, and the
/// detection review's data-plane routes, which do (`scope`).
public enum WatchBearerPlane: Equatable {
  case live
  case controls
}

public enum WatchHubWire {
  public static let reportMinGapMs: Double = 10_000
  public static let liveClient = "watch"

  /// `https://host[:port]` of a hub address, or nil. The bearer never travels in the clear (the phone's `HubRoute`
  /// policy), so an http address is not an address.
  public static func hubURL(_ raw: String) -> URL? {
    guard let url = URL(string: raw), url.scheme?.lowercased() == "https", url.host != nil
    else { return nil }
    return url
  }

  // MARK: Requests

  static func request(_ base: URL, path: String, query: [URLQueryItem] = [], method: String) -> URLRequest? {
    guard base.scheme?.lowercased() == "https", var parts = URLComponents(url: base, resolvingAgainstBaseURL: false)
    else { return nil }
    // `path` is already percent-encoded (a media id carries `:` and `@`), so it goes in as is.
    let prefix = parts.percentEncodedPath.hasSuffix("/") ? String(parts.percentEncodedPath.dropLast()) : parts.percentEncodedPath
    parts.percentEncodedPath = prefix + path
    parts.queryItems = query.isEmpty ? nil : query
    guard let url = parts.url else { return nil }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.cachePolicy = .reloadIgnoringLocalCacheData
    return request
  }

  static func json(_ request: URLRequest?, body: [String: Any]?, bearer: String?) -> URLRequest? {
    guard var request else { return nil }
    if let bearer { request.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization") }
    if let body {
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    }
    return request
  }

  public struct DeviceFacts: Equatable {
    public let name: String
    public let model: String
    public let osName: String
    public let osVersion: String
    public let appVersion: String

    public init(name: String, model: String, osName: String, osVersion: String, appVersion: String) {
      self.name = name
      self.model = model
      self.osName = osName
      self.osVersion = osVersion
      self.appVersion = appVersion
    }
  }

  public static func pairRequest(
    hub: URL, grant: String, installationId: String, facts: DeviceFacts, replaceDeviceId: Int?
  ) -> URLRequest? {
    var body: [String: Any] = [
      "grant": grant, "installationId": installationId, "name": facts.name, "model": facts.model,
      "osName": facts.osName, "osVersion": facts.osVersion, "appVersion": facts.appVersion,
    ]
    if let replaceDeviceId { body["replaceDeviceId"] = replaceDeviceId }
    return json(
      request(hub, path: "/addon/provider-personal-devices/watch/pair", method: "POST"), body: body, bearer: nil)
  }

  public static func credentialRequest(hub: URL, token: String) -> URLRequest? {
    json(request(hub, path: "/addon/provider-personal-devices/watch/credential", method: "POST"), body: nil, bearer: token)
  }

  public struct ReportBody: Equatable {
    public let installationId: String
    public let atMs: Double
    public let batteryPercent: Double?
    public let charging: Bool?
    public let foreground: Bool?

    public init(installationId: String, atMs: Double, batteryPercent: Double?, charging: Bool?, foreground: Bool?) {
      self.installationId = installationId
      self.atMs = atMs
      self.batteryPercent = batteryPercent
      self.charging = charging
      self.foreground = foreground
    }
  }

  public static func reportRequest(hub: URL, token: String, report: ReportBody) -> URLRequest? {
    var body: [String: Any] = ["installationId": report.installationId, "at": Int(report.atMs)]
    if let level = report.batteryPercent, let charging = report.charging {
      body["battery"] = ["level": min(100, max(0, level)), "charging": charging] as [String: Any]
    }
    if let foreground = report.foreground { body["appState"] = foreground ? "foreground" : "background" }
    return json(
      request(hub, path: "/addon/provider-personal-devices/watch/report", method: "POST"), body: body, bearer: token)
  }

  /// The widths the watch asks a still for: the hub snaps up to its next size and never upscales.
  public enum StillWidth {
    /// The pane: the hub's 480 tier decodes to the 420 px the pane shows.
    public static let pane = 480
    /// A strip thumbnail (39 pt wide, so 96 px is crisp on a 2x screen).
    public static let thumbnail = 96
  }

  /// A GET of one push media item (`artifact:<id>`, the hand-over value) with the watch's own token.
  /// nil for a value the hand-over would not have accepted.
  /// `width` (`?w=`, snapped up to a ladder rung, see `HubRoute.artifactQuery`) resizes a still or a GIF only; nil asks for the original.
  public static func mediaRequest(
    hub: URL, token: String, path: String, mediaType: String, width: Int? = nil, timeout: TimeInterval = 20
  ) -> URLRequest? {
    guard let id = HubRoute.artifactId(of: path),
      let route = HubRoute.encodedPath(.artifacts, segments: ["a", id]),
      var request = json(
        request(hub, path: route, query: HubRoute.artifactQuery(width: width, mediaType: mediaType), method: "GET"),
        body: nil, bearer: token)
    else { return nil }
    request.timeoutInterval = timeout
    return request
  }

  /// `GET live/<dlv>` with the watch's own credential: the exchange answer names the camera (`deviceId`) of a delivery
  /// whose push carried no sealed one. Only the reference is sent; nothing of the answer but the id is kept.
  public static func liveGrantRequest(hub: URL, token: String, path: String) -> URLRequest? {
    guard let segments = LiveGrant.segments(of: path), let route = HubRoute.encodedPath(.pipelineAnalytics, segments: segments)
    else { return nil }
    return json(request(hub, path: route, method: "GET"), body: nil, bearer: token)
  }

  /// The camera of a 200 exchange answer, decoded as the phone decodes it; nil for anything that is not a positive id.
  public static func decodeLiveGrantCamera(_ data: Data) -> Int? {
    guard let id = object(data)?["deviceId"] as? NSNumber, id.doubleValue == id.doubleValue.rounded(), id.intValue > 0
    else { return nil }
    return id.intValue
  }

  /// `intent` is the wire's: `play` is the viewer's explicit Live tap and may wake a sleeping battery camera, `glance`
  /// (the diagnostics probe, a grid, a complication) never does.
  public enum LiveIntent: String { case play, glance }

  public static func liveSessionRequest(
    hub: URL, token: String, cameraId: Int, width: Int, fps: Int, intent: LiveIntent = .glance
  ) -> URLRequest? {
    let body: [String: Any] = ["w": width, "fps": fps, "slot": "low", "intent": intent.rawValue, "client": liveClient]
    return json(
      request(hub, path: "/addon/stream-broker/live/\(cameraId)/session", method: "POST"), body: body, bearer: token)
  }

  public static func liveFrameRequest(hub: URL, token: String, cameraId: Int, sid: String, after: Int?) -> URLRequest? {
    var query = [URLQueryItem(name: "sid", value: sid)]
    if let after { query.append(URLQueryItem(name: "after", value: String(after))) }
    return json(
      request(hub, path: "/addon/stream-broker/live/\(cameraId)/frame", query: query, method: "GET"), body: nil,
      bearer: token)
  }

  /// Audio fetches do not extend the session: while listening, this `PATCH` (or the gated frame poll) does.
  public static func liveKeepaliveRequest(hub: URL, token: String, cameraId: Int, sid: String) -> URLRequest? {
    json(
      request(
        hub, path: "/addon/stream-broker/live/\(cameraId)/session", query: [URLQueryItem(name: "sid", value: sid)],
        method: "PATCH"), body: [:], bearer: token)
  }

  public static func liveCloseRequest(hub: URL, token: String, cameraId: Int, sid: String) -> URLRequest? {
    json(
      request(
        hub, path: "/addon/stream-broker/live/\(cameraId)/session", query: [URLQueryItem(name: "sid", value: sid)],
        method: "DELETE"), body: nil, bearer: token)
  }

  // MARK: Answers

  private static func object(_ data: Data) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  private static func number(_ value: Any?) -> Double? { (value as? NSNumber)?.doubleValue }

  private static func credential(_ value: Any?) -> WatchCredential? {
    guard let raw = value as? [String: Any], let token = raw["token"] as? String, !token.isEmpty,
      let expiresAt = number(raw["expiresAt"]), let refreshAfter = number(raw["refreshAfter"])
    else { return nil }
    return WatchCredential(token: token, expiresAt: expiresAt, refreshAfter: refreshAfter)
  }

  public static func decodePair(_ data: Data) -> WatchPairAnswer? {
    guard let raw = object(data), let deviceId = (raw["deviceId"] as? NSNumber)?.intValue, deviceId > 0,
      let credential = credential(raw["credential"]), let hubId = raw["hubId"] as? String,
      let hubName = raw["hubName"] as? String
    else { return nil }
    let media = raw["mediaBase"] as? [String: Any]
    return WatchPairAnswer(
      deviceId: deviceId, credential: credential, hubId: hubId, hubName: hubName,
      mediaBase: WatchMediaBase(public: media?["public"] as? String, local: media?["local"] as? String))
  }

  public static func decodeCredential(_ data: Data) -> WatchCredentialAnswer? {
    guard let raw = object(data), let rotated = raw["rotated"] as? Bool else { return nil }
    if rotated { return credential(raw["credential"]).map(WatchCredentialAnswer.rotated) }
    return number(raw["expiresAt"]).map { WatchCredentialAnswer.unchanged(expiresAt: $0) }
  }

  public static func decodeReport(_ data: Data) -> WatchReportAnswer? {
    guard let raw = object(data), let accepted = raw["accepted"] as? Bool else { return nil }
    if accepted { return .accepted }
    let reason = raw["reason"] as? String ?? "unspecified"
    return reason == "too-soon" ? .tooSoon : .refused(reason)
  }

  public static func decodeLiveSession(_ data: Data) -> WatchLiveSession? {
    guard let raw = object(data), let sid = raw["sid"] as? String, !sid.isEmpty,
      let w = (raw["w"] as? NSNumber)?.intValue, let fps = (raw["fps"] as? NSNumber)?.intValue,
      let keepaliveMs = (raw["keepaliveMs"] as? NSNumber)?.intValue, let pollMs = (raw["pollMs"] as? NSNumber)?.intValue
    else { return nil }
    let audio = (raw["audio"] as? [String: Any])?["url"] as? String
    return WatchLiveSession(
      sid: sid, w: w, fps: fps, keepaliveMs: keepaliveMs, pollMs: pollMs, audioURL: audio.flatMap { $0.isEmpty ? nil : $0 },
      talk: raw["talk"] as? Bool ?? false)
  }

  /// The playable audio URL: https only, an absolute URL as is, a path resolved under the base path of the hub that answered.
  public static func audioURL(_ raw: String, hub: URL) -> URL? {
    if raw.hasPrefix("/"), !raw.hasPrefix("//") {
      guard var parts = URLComponents(url: hub, resolvingAgainstBaseURL: false) else { return nil }
      // The same prefix rule as `request`: a hub served under a base path keeps it.
      let prefix = parts.percentEncodedPath.hasSuffix("/") ? String(parts.percentEncodedPath.dropLast()) : parts.percentEncodedPath
      parts.percentEncodedPath = prefix + raw
      parts.query = nil
      return parts.url.flatMap { $0.scheme?.lowercased() == "https" ? $0 : nil }
    }
    return hubURL(raw)
  }

  /// The audio URL as a log line may carry it: the path segment after `live-audio/<id>/` is the credential and is
  /// replaced; with no such segment the whole path goes. The query is dropped.
  public static func redactedAudio(_ url: URL) -> String {
    let host = url.host ?? "?"
    let segments = url.path.split(separator: "/").map(String.init)
    guard let at = segments.firstIndex(of: "live-audio"), segments.count > at + 2 else { return "https://\(host)/<redacted>" }
    var shown = segments
    shown[at + 2] = "<redacted>"
    return "https://\(host)/" + shown.joined(separator: "/")
  }

  public static func decodeLiveRefusal(_ data: Data, header: String?) -> WatchLiveRefusal? {
    let body = object(data)
    // The header is always present on the live plane; the body reason is the fallback.
    guard let reason = header ?? body?["reason"] as? String else { return nil }
    return WatchLiveRefusal(reason: reason, retryAfterS: (body?["retryAfterS"] as? NSNumber)?.intValue)
  }

  // MARK: Decisions

  /// A 401 is the credential's: `rotated` may be a superseded token, anything else is unpaired.
  public static func bearerVerdict(
    status: Int, refusalReason: String?, plane: WatchBearerPlane = .live
  ) -> WatchBearerVerdict {
    if (200..<300).contains(status) { return .ok }
    guard status == 401 else { return .other }
    // A 401 on the controls plane says nothing about the pairing, with no reason (tRPC) or with one (the review's `scope`):
    // a controls call never unpairs. Unpairing is the live plane's decision.
    if plane == .controls { return .rejected }
    return refusalReason == "rotated" ? .staleToken : .unpaired
  }

  /// The hub's answer to a credential refresh. `sentToken` is the token the call carried, `heldToken` the one the
  /// keychain holds when the answer arrives: when they differ a concurrent refresh already replaced it, so a 401
  /// "rotated" is the loser's own stale token and must neither unpair nor overwrite the newer record.
  public static func refreshStep(status: Int?, decoded: Bool, sentToken: String, heldToken: String?) -> WatchRefreshStep {
    guard let heldToken else { return .unpair }
    if heldToken != sentToken { return .superseded }
    guard let status else { return .transient }
    if status == 401 { return .unpair }
    return status == 200 && decoded ? .apply : .transient
  }

  /// After a stale-token 401 on a Bearer call: if the keychain already holds a newer token, retry with it instead of
  /// refreshing again.
  public static func retryWithoutRefresh(sentToken: String, heldToken: String?) -> Bool {
    guard let heldToken else { return false }
    return heldToken != sentToken
  }

  /// The watch asks again no sooner than the hub's minimum gap, whatever it was told last.
  public static func reportAllowed(lastAttemptMs: Double?, nowMs: Double) -> Bool {
    guard let lastAttemptMs else { return true }
    return nowMs - lastAttemptMs >= reportMinGapMs
  }

  /// The watch's own refresh is due when the hub's `refreshAfter` has passed, or the token is already unusable.
  public static func refreshNeeded(_ credential: WatchCredential, nowMs: Double) -> Bool {
    credential.refreshDue(nowMs: nowMs) || credential.expired(nowMs: nowMs)
  }

  /// The result sent back to the phone. Outcome names only; never the grant, a token or an address.
  public static func pairOutcome(status: Int?, decoded: Bool) -> String {
    guard let status else { return "unreachable" }
    switch status {
    case 201: return decoded ? "paired" : "failed"
    case 401: return "invalid"
    case 400, 415: return "badRequest"
    default: return "failed"
    }
  }
}

/// The phone asking the watch to forget a hub it removed (planning#1391): by the id the phone knows the hub by.
public struct WatchUnpairRequest: Equatable {
  public static let kind = "watch-unpair"
  public let hubKey: String

  public init?(_ body: [String: Any]) {
    guard body["kind"] as? String == Self.kind, let key = body["hubKey"] as? String, !key.isEmpty else { return nil }
    hubKey = key
  }
}
