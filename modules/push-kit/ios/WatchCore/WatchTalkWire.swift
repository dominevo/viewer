import Foundation

/// The watch's push-to-talk wire (planning#1282, P3e-1): the requests the watch sends to the hub's talk plane and what
/// the answers mean. Half duplex, one talker per camera, G.711 µ-law 8 kHz mono. No network, no UI.
///
/// ```
/// POST   /addon/stream-broker/talk/<deviceId>/session[?sid=]            -> 201 {sid, codec, sampleRate, channels, maxMs, idleMs, chunkMaxBytes}
/// POST   /addon/stream-broker/talk/<deviceId>/audio?sid=&seq=  (µ-law)  -> 204
/// DELETE /addon/stream-broker/talk/<deviceId>/session?sid=              -> 204
/// ```
public enum WatchTalkWire {
  public static let codec = "g711ulaw"
  public static let sampleRate = 8_000
  /// One chunk is 100 ms of audio: 800 bytes at 8 kHz µ-law.
  public static let chunkBytes = 800
  public static let chunkMs = 100
  /// The hub orders by `seq` and holds a gap for 150 ms; more than two chunks in flight would only widen the gap.
  public static let maxInFlight = 2
  /// The client's own ceiling: 10 minutes. The hub's `maxMs` from the 201 answer wins when it is shorter; the limit
  /// is never shown.
  public static let maxTalkMs = 600_000

  // MARK: Requests

  public static func sessionRequest(hub: URL, token: String, deviceId: Int, sid: String? = nil) -> URLRequest? {
    WatchHubWire.json(
      WatchHubWire.request(
        hub, path: "/addon/stream-broker/talk/\(deviceId)/session",
        query: sid.map { [URLQueryItem(name: "sid", value: $0)] } ?? [], method: "POST"),
      body: nil, bearer: token)
  }

  /// One chunk of raw µ-law. `seq` counts from 0 within a session; `body` is at most `chunkMaxBytes`.
  public static func audioRequest(hub: URL, token: String, deviceId: Int, sid: String, seq: Int, body: Data)
    -> URLRequest?
  {
    guard seq >= 0, var request = WatchHubWire.json(
      WatchHubWire.request(
        hub, path: "/addon/stream-broker/talk/\(deviceId)/audio",
        query: [URLQueryItem(name: "sid", value: sid), URLQueryItem(name: "seq", value: String(seq))], method: "POST"),
      body: nil, bearer: token)
    else { return nil }
    request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
    request.httpBody = body
    request.timeoutInterval = 5
    return request
  }

  public static func closeRequest(hub: URL, token: String, deviceId: Int, sid: String) -> URLRequest? {
    WatchHubWire.json(
      WatchHubWire.request(
        hub, path: "/addon/stream-broker/talk/\(deviceId)/session", query: [URLQueryItem(name: "sid", value: sid)],
        method: "DELETE"),
      body: nil, bearer: token)
  }

  // MARK: Answers

  /// One talk session as the hub opened it.
  public struct Session: Equatable {
    public let sid: String
    public let maxMs: Int
    public let idleMs: Int
    public let chunkMaxBytes: Int

    public init(sid: String, maxMs: Int, idleMs: Int, chunkMaxBytes: Int) {
      self.sid = sid
      self.maxMs = maxMs
      self.idleMs = idleMs
      self.chunkMaxBytes = chunkMaxBytes
    }
  }

  /// nil unless the hub speaks the audio the watch sends (µ-law, 8 kHz, mono): a session in another format would be
  /// noise on the camera's speaker.
  public static func decodeSession(_ data: Data) -> Session? {
    guard let raw = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let sid = raw["sid"] as? String, !sid.isEmpty, raw["codec"] as? String == codec,
      (raw["sampleRate"] as? NSNumber)?.intValue == sampleRate, (raw["channels"] as? NSNumber)?.intValue == 1,
      let maxMs = (raw["maxMs"] as? NSNumber)?.intValue, maxMs > 0,
      let idleMs = (raw["idleMs"] as? NSNumber)?.intValue, idleMs > 0,
      let chunkMax = (raw["chunkMaxBytes"] as? NSNumber)?.intValue, chunkMax >= chunkBytes
    else { return nil }
    return Session(sid: sid, maxMs: maxMs, idleMs: idleMs, chunkMaxBytes: chunkMax)
  }

  public enum Reason: Equatable {
    /// 409: someone else is talking on this camera.
    case busy
    /// 404 `talk-unsupported`: no intercom, so the talk button is not offered.
    case unsupported
    /// 410: the session ended (idle, 60 s, superseded): open a new one.
    case sessionGone
    /// 404 `not-found`: not allowed to use the camera, or no such camera.
    case notFound
    case badRequest
    /// 503 `source-unavailable`: the camera's speaker path is not there right now.
    case sourceUnavailable
    /// 429 `rate-limited` and 503 `capacity`.
    case overloaded
    /// A reason this build does not know, or a status with none.
    case other
  }

  /// A refusal of the talk plane: why, and how many seconds the hub asks the watch to wait.
  public struct Refusal: Equatable {
    public let reason: Reason
    public let retryAfterS: Int?

    public init(reason: Reason, retryAfterS: Int? = nil) {
      self.reason = reason
      self.retryAfterS = retryAfterS
    }
  }

  /// `X-Live-Refusal` is always present on a refusal; the body's reason is the fallback. `Retry-After` (seconds) wins
  /// over the body's `retryAfterS`. The status disambiguates the two 404 reasons only when both are missing.
  public static func decodeRefusal(status: Int, data: Data, header: String?, retryAfter: String?) -> Refusal {
    let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    let name = header ?? body?["reason"] as? String
    let retry = retryAfter.flatMap { Int($0.trimmingCharacters(in: .whitespaces)) }.flatMap { $0 > 0 ? $0 : nil }
      ?? (body?["retryAfterS"] as? NSNumber).map(\.intValue).flatMap { $0 > 0 ? $0 : nil }
    return Refusal(reason: reason(status: status, name: name), retryAfterS: retry)
  }

  static func reason(status: Int, name: String?) -> Reason {
    switch name {
    case "busy": return .busy
    case "talk-unsupported": return .unsupported
    case "session-gone": return .sessionGone
    case "not-found": return .notFound
    case "bad-request": return .badRequest
    case "source-unavailable": return .sourceUnavailable
    case "rate-limited", "capacity": return .overloaded
    default:
      switch status {
      case 409: return .busy
      case 410: return .sessionGone
      case 400: return .badRequest
      case 404: return .unsupported
      case 429: return .overloaded
      case 503: return .sourceUnavailable
      default: return .other
      }
    }
  }
}
