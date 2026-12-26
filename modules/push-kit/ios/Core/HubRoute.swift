import Foundation

/// The hub routes an extension calls with the device credential (planning#1285 S3). A push names them by a
/// RELATIVE path (`live/<dlv>`, `push/delivery/<dlv>`; media is `artifact:<id>`); the
/// base is the endpoint the app registered, the credential rides in `Authorization: Bearer`, and nothing secret is
/// ever in the URL. A path that does not parse here is never requested.
public enum HubRoute {
  /// The addon data plane a path belongs to; the hub gates both with the same device credential.
  public enum Namespace: String {
    case personalDevices = "/addon/provider-personal-devices/"
    case pipelineAnalytics = "/addon/pipeline-analytics/"
    /// The per-device snapshot route (`media/<deviceId>.jpg`); the watch reads only its cache-only form.
    case snapshot = "/addon/snapshot/"
    /// The hub's artifacts service: every notification attachment is `artifact/a/<id>` (planning#1404).
    case artifacts = "/addon/artifacts/"
  }

  public static let maxPathLength = 256
  public static let maxSegments = 6

  private static let unreserved = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~"

  /// What a segment of a push path may contain: unreserved characters only (a delivery reference is base64url, so it
  /// never needs escaping). Nothing that could end a segment or start a query is accepted.
  private static let segmentCharacters = CharacterSet(charactersIn: unreserved)

  /// What goes into a request path as is; everything else is percent-encoded and the hub decodes each segment
  /// (`decodeURIComponent`).
  private static let encodedCharacters = CharacterSet(charactersIn: unreserved)

  /// The segments of a relative path from a push, or nil when it is not one: empty, absolute, a scheme, a query or
  /// fragment, a dot segment, an unusual character. Strict on purpose: the hub's own ids are plain.
  public static func segments(of path: String) -> [String]? {
    guard !path.isEmpty, path.count <= maxPathLength else { return nil }
    let parts = path.split(separator: "/", omittingEmptySubsequences: false).map(String.init)
    guard parts.count <= maxSegments else { return nil }
    for part in parts {
      guard !part.isEmpty, part != ".", part != "..", part.unicodeScalars.allSatisfy(segmentCharacters.contains) else {
        return nil
      }
    }
    return parts
  }

  /// The segments of a path that has the given literal lead and a segment count in `count`, or nil. A bare id such
  /// as `javascript:1` is a valid single segment and never a hub route.
  public static func segments(of path: String, leading: [String], count: ClosedRange<Int>) -> [String]? {
    guard let parts = segments(of: path), count.contains(parts.count), Array(parts.prefix(leading.count)) == leading
    else { return nil }
    return parts
  }

  /// The opaque reference of ONE delivery (`dlv_` + 22 base64url characters): the only name the hub's live, controls,
  /// action and full-payload paths take, and the push's `n`. Another shape (a camera id, an internal id) is never sent.
  private static let deliveryRefCharacters = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")

  public static func isDeliveryRef(_ value: String) -> Bool {
    guard value.count == 26, value.hasPrefix("dlv_") else { return false }
    return value.dropFirst(4).unicodeScalars.allSatisfy(deliveryRefCharacters.contains)
  }

  /// The prefix of a media attachment value: `IMAGE:artifact:<id>` carries `artifact:<id>` after the first colon.
  public static let artifactPrefix = "artifact:"

  /// The id of an attachment value `artifact:<id>`, or nil: another shape, an empty or over-long id, any character
  /// that is not unreserved (an id never holds a separator, a query or a colon).
  public static func artifactId(of value: String) -> String? {
    guard value.hasPrefix(artifactPrefix) else { return nil }
    let id = String(value.dropFirst(artifactPrefix.count))
    guard !id.isEmpty, id.count <= 128, id.unicodeScalars.allSatisfy(encodedCharacters.contains) else { return nil }
    return id
  }

  /// The widths the hub serves a still or a GIF at, each cached per (id, width). It snaps a width UP to the next
  /// rung and serves anything above the last at the last; the phone asks for a rung itself.
  public static let artifactWidthLadder = [64, 96, 128, 160, 192, 256, 320, 480, 640, 960, 1280]

  /// The rung a desired pixel width is asked at: rounded UP, capped at 1280. nil for a width that is not positive.
  public static func artifactRung(for width: Int) -> Int? {
    guard width > 0 else { return nil }
    return artifactWidthLadder.first { $0 >= width } ?? artifactWidthLadder[artifactWidthLadder.count - 1]
  }

  /// The ONE place that says what `w` is: the target width in pixels (`?w=256`), ONE per URL, asked only of a
  /// still or a GIF. A clip or audio (byte ranges), and a width that is not positive, send none: the original.
  public static func artifactQuery(width: Int?, mediaType: String) -> [URLQueryItem] {
    guard let width = width, let rung = artifactRung(for: width), ["IMAGE", "GIF"].contains(mediaType.uppercased())
    else { return [] }
    return [URLQueryItem(name: "w", value: String(rung))]
  }

  /// The GET of one attachment `artifact:<id>`: `<hub>/addon/artifacts/a/<id>[?w=]`, the device credential in the
  /// Bearer header and nowhere else. nil for another value shape or a clear-text endpoint.
  public static func artifactRequest(
    value: String, mediaType: String, width: Int? = nil, credentials: ApiCredentials, timeout: TimeInterval
  ) -> URLRequest? {
    guard let id = artifactId(of: value),
      var built = request(.artifacts, segments: ["a", id], method: "GET", credentials: credentials, timeout: timeout)
    else { return nil }
    let query = artifactQuery(width: width, mediaType: mediaType)
    guard !query.isEmpty, let url = built.url, var components = URLComponents(url: url, resolvingAgainstBaseURL: false)
    else { return built }
    components.queryItems = query
    guard let withQuery = components.url else { return nil }
    built.url = withQuery
    return built
  }

  /// Why `artifactRequest` answered nil, as a log word.
  public static func artifactUnavailableReason(value: String, credentials: ApiCredentials) -> String {
    if credentials.endpoint.scheme?.lowercased() != "https" { return "insecure-endpoint" }
    return artifactId(of: value) == nil ? "bad-path" : "bad-request"
  }

  /// A code from a button: opaque to the phone, so any short printable text; it is percent-encoded into the path.
  public static func isUsableCode(_ code: String) -> Bool {
    !code.isEmpty && code.count <= 128 && code.unicodeScalars.allSatisfy { $0.value >= 0x20 && $0.value != 0x7f }
  }

  private static func encoded(_ segment: String) -> String? {
    segment.addingPercentEncoding(withAllowedCharacters: encodedCharacters)
  }

  /// The absolute request path of `segments` under a namespace (`/addon/artifacts/a/<id>`), each
  /// segment percent-encoded; nil when there is none or one cannot be written. The watch builds its own Bearer
  /// request from it; like `request`, that request is https only.
  public static func encodedPath(_ namespace: Namespace, segments: [String]) -> String? {
    guard !segments.isEmpty else { return nil }
    let parts = segments.compactMap(encoded)
    guard parts.count == segments.count else { return nil }
    return namespace.rawValue + parts.joined(separator: "/")
  }

  /// One request to the hub: https only (the bearer never travels in the clear), the credential in the header and
  /// nowhere else. nil when the endpoint is not https or a segment cannot be written.
  public static func request(
    _ namespace: Namespace, segments: [String], method: String, credentials: ApiCredentials, timeout: TimeInterval
  ) -> URLRequest? {
    guard credentials.endpoint.scheme?.lowercased() == "https", let path = encodedPath(namespace, segments: segments)
    else { return nil }
    let text = credentials.endpoint.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let url = URL(string: base + path) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = method
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  /// Why `request` answered nil, as a log word: a clear-text endpoint is named, never silently dropped.
  public static func unavailableReason(path: String, credentials: ApiCredentials) -> String {
    if credentials.endpoint.scheme?.lowercased() != "https" { return "insecure-endpoint" }
    guard let parts = segments(of: path) else { return "bad-path" }
    // A delivery route whose reference is not a `dlv_` one is a bad path, not a request the hub refused.
    switch parts[0] {
    case "push" where parts.count == 3 && !isDeliveryRef(parts[2]): return "bad-path"
    case "live", "controls": if parts.count != 2 || !isDeliveryRef(parts[1]) { return "bad-path" }
    // `review/<dlv>` and its frame `review/<dlv>/frame`, nothing else.
    case "review": if ReviewGrant.segments(of: path) == nil && ReviewGrant.frameSegments(of: path) == nil { return "bad-path" }
    // `content/<dlv>`, nothing else under that head.
    case "content": if NotificationContentClient.segments(of: path) == nil { return "bad-path" }
    default: break
    }
    return "bad-request"
  }

  /// `request` for a path as a push carries it.
  public static func request(
    _ namespace: Namespace, path: String, method: String, credentials: ApiCredentials, timeout: TimeInterval
  ) -> URLRequest? {
    guard let parts = segments(of: path) else { return nil }
    return request(namespace, segments: parts, method: method, credentials: credentials, timeout: timeout)
  }
}

/// What the hub's gate or route answered, as the phone acts on it. A 4xx is final: nothing here asks again.
public enum HubRefusal: Equatable {
  /// 404 unknown|expired and 410: the delivery, the media or the grant is gone. The view says so and stays.
  case gone
  /// 401: the device credential was refused; `reason` is `revoked|rotated|expired|scope`, or `unknown`.
  case credential(String)
  /// Anything else: another status, with the hub's own reason when it is one of the few it speaks.
  case failed(Int, String?)

  private static let credentialReasons: Set<String> = ["revoked", "rotated", "expired", "scope"]
  private static let routeReasons: Set<String> = [
    "already-used", "refused", "no-access", "not-owner", "camera-gone", "camera-disabled", "unavailable",
    "no-public-endpoint", "mint-failed", "unknown-action", "scope", "no-caller", "failed",
  ]

  private static let refusalWhys: Set<String> = ["already-in-mode", "not-disarmed", "outside-schedule"]

  public static func of(status: Int, body: Data = Data()) -> HubRefusal {
    let reason = reasonField(body)
    switch status {
    case 401: return .credential(reason.flatMap { credentialReasons.contains($0) ? $0 : nil } ?? "unknown")
    case 404, 410: return .gone
    default:
      // A refusal the hub explains with a word this build has a sentence for is that word.
      if reason == "refused", let why = field("why", of: body), refusalWhys.contains(why) { return .failed(status, why) }
      return .failed(status, reason.flatMap { routeReasons.contains($0) ? $0 : nil })
    }
  }

  /// The `reason` of a JSON answer; nothing else the hub wrote can reach a log or a screen.
  private static func reasonField(_ body: Data) -> String? { field("reason", of: body) ?? field("error", of: body) }

  private static func field(_ name: String, of body: Data) -> String? {
    guard !body.isEmpty, body.count <= 4096,
      let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
    else { return nil }
    return object[name] as? String
  }

  /// What the slot does about this answer: only a 401 that names `revoked`, `expired` or `rotated` acts on it. `scope`
  /// (a fine credential asked for something it may not do) and an unknown body leave the slot alone. The one mapping
  /// every hub caller shares (planning#1285).
  public var slotAction: CredentialRefusal? {
    guard case .credential(let reason) = self else { return nil }
    switch reason {
    case "revoked": return .revoked
    case "expired": return .drop
    case "rotated": return .rotated
    default: return nil
    }
  }

  /// Tells `handler` what the slot must do about this answer, with the token that was refused.
  public func reportRefusal(token: String, to handler: CredentialRefusedHandler?) {
    if let action = slotAction { handler?(action, token) }
  }

  /// The log category: a status and a short word, never a URL or a body.
  public var logReason: String {
    switch self {
    case .gone: return "gone"
    case .credential(let reason): return "credential-\(reason)"
    case .failed(let status, let reason): return reason.map { "http-\(status)-\($0)" } ?? "http-\(status)"
    }
  }
}

/// What the hub's 401 says about the credential (`reason` in its body): the extension acts on the slot, never on the
/// app's session.
public enum CredentialRefusal: Equatable {
  /// expired: the credential is dead, the slot's copy goes and the app may ask for a new one.
  case drop
  /// revoked: the device is gone; the copy goes and a marker stops the app from asking for a new one.
  case revoked
  /// rotated: a newer one exists; this copy is marked so the app registers again.
  case rotated
}

/// Acts on the credential slot: the refusal, and the token that was refused (the slot is touched only while it still
/// holds that token).
public typealias CredentialRefusedHandler = (CredentialRefusal, String) -> Void

extension RegistrationStore {
  /// The handler that applies a refusal to this slot.
  public func credentialRefused() -> CredentialRefusedHandler {
    { refusal, token in
      switch refusal {
      case .revoked: try? self.markCredentialRevoked(ifToken: token)
      case .drop: try? self.clearCredential(ifToken: token)
      case .rotated: try? self.markCredentialExpired(ifToken: token)
      }
    }
  }
}
