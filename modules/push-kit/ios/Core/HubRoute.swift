import Foundation

/// The hub routes an extension calls with the device credential (planning#1285 S3). A push names them by a
/// RELATIVE path (`media/<deliveryId>/still`, `live/<cameraId>/<deliveryId>`, `push/delivery/<deliveryId>`); the
/// base is the endpoint the app registered, the credential rides in `Authorization: Bearer`, and nothing secret is
/// ever in the URL. A path that does not parse here is never requested.
public enum HubRoute {
  /// The addon data plane a path belongs to; the hub gates both with the same device credential.
  public enum Namespace: String {
    case personalDevices = "/addon/provider-personal-devices/"
    case pipelineAnalytics = "/addon/pipeline-analytics/"
  }

  public static let maxPathLength = 256
  public static let maxSegments = 6

  private static let unreserved = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~"

  /// What a segment of a push path may contain. The hub's delivery id is the outbox entry id
  /// `<ruleId>:<dedupRef>:<targetId>`, and a dedupRef may carry `@` (`<recordId>@<deviceId>:<recordAt>`), so
  /// `:` and `@` are ids, not separators. Nothing that could end a segment or start a query is accepted.
  private static let segmentCharacters = CharacterSet(charactersIn: unreserved + ":@")

  /// What goes into a request path as is; everything else, `:` and `@` included, is percent-encoded and the hub
  /// decodes each segment (`decodeURIComponent`).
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

  /// A code from a button: opaque to the phone, so any short printable text; it is percent-encoded into the path.
  public static func isUsableCode(_ code: String) -> Bool {
    !code.isEmpty && code.count <= 128 && code.unicodeScalars.allSatisfy { $0.value >= 0x20 && $0.value != 0x7f }
  }

  private static func encoded(_ segment: String) -> String? {
    segment.addingPercentEncoding(withAllowedCharacters: encodedCharacters)
  }

  /// One request to the hub: https only (the bearer never travels in the clear), the credential in the header and
  /// nowhere else. nil when the endpoint is not https or a segment cannot be written.
  public static func request(
    _ namespace: Namespace, segments: [String], method: String, credentials: ApiCredentials, timeout: TimeInterval
  ) -> URLRequest? {
    guard credentials.endpoint.scheme?.lowercased() == "https", !segments.isEmpty else { return nil }
    let parts = segments.compactMap(encoded)
    guard parts.count == segments.count else { return nil }
    let text = credentials.endpoint.absoluteString
    let base = text.hasSuffix("/") ? String(text.dropLast()) : text
    guard let url = URL(string: base + namespace.rawValue + parts.joined(separator: "/")) else { return nil }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = method
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  /// Why `request` answered nil, as a log word: a clear-text endpoint is named, never silently dropped.
  public static func unavailableReason(path: String, credentials: ApiCredentials) -> String {
    if credentials.endpoint.scheme?.lowercased() != "https" { return "insecure-endpoint" }
    return segments(of: path) == nil ? "bad-path" : "bad-request"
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

  public static func of(status: Int, body: Data = Data()) -> HubRefusal {
    let reason = reasonField(body)
    switch status {
    case 401: return .credential(reason.flatMap { credentialReasons.contains($0) ? $0 : nil } ?? "unknown")
    case 404, 410: return .gone
    default: return .failed(status, reason.flatMap { routeReasons.contains($0) ? $0 : nil })
    }
  }

  /// The `reason` of a JSON answer; nothing else the hub wrote can reach a log or a screen.
  private static func reasonField(_ body: Data) -> String? {
    guard !body.isEmpty, body.count <= 4096,
      let object = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
    else { return nil }
    return (object["reason"] as? String) ?? (object["error"] as? String)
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
