import Foundation

/// A LIVE_GRANT attachment: a one-shot exchange URL that turns into a view-only
/// live page. The signature in the URL is the credential, so the URL is never
/// logged and the exchange runs only when the user expands the notification.
public enum LiveGrant {
  /// The media type of the attachment; its value is the exchange URL.
  public static let mediaType = "LIVE_GRANT"
  /// Request timeout, seconds. A 4xx is never retried.
  public static let timeout: TimeInterval = 10

  /// What the hub answered.
  public struct Session: Equatable {
    public let embedURL: String
    public let shareToken: String
  }

  public enum Failure: Equatable {
    /// 410: the grant was used, ran out, or is unknown.
    case expired
    /// Anything else: other statuses, a bad body, the network, a timeout.
    case unavailable
  }

  /// Raw transport result: a status and body, or nil status for a network failure.
  public struct Response {
    public let status: Int?
    public let body: Data
    public init(status: Int?, body: Data) {
      self.status = status
      self.body = body
    }
  }

  /// The HTTP layer, stubbed in tests.
  public protocol Transport {
    func post(_ url: URL, timeout: TimeInterval, completion: @escaping (Response) -> Void)
  }

  public struct Outcome: Equatable {
    public let liveURL: URL?
    public let failure: Failure?
    /// Status and error code only; never the URL, query or token.
    public let logLine: String
    /// The token for the control chips, when the hub sent a usable hub origin.
    public let pass: LivePass?

    public init(liveURL: URL?, failure: Failure?, logLine: String, pass: LivePass? = nil) {
      self.liveURL = liveURL
      self.failure = failure
      self.logLine = logLine
      self.pass = pass
    }

    /// A pass read back from the keychain: no exchange happened.
    static func cached(_ pass: LivePass) -> Outcome {
      Outcome(
        liveURL: LiveGrant.liveURL(for: Session(embedURL: pass.embedURL, shareToken: pass.shareToken)),
        failure: nil, logLine: "live pass from cache", pass: pass)
    }

    /// The grant was already used by this process and no pass was kept.
    static let consumed = Outcome(liveURL: nil, failure: .expired, logLine: "live grant already used")
  }

  /// Applies when the hub omits `expiresAt`: shorter than the 10 minutes a token lives.
  static let defaultLifetime: TimeInterval = 540

  private struct Body: Decodable {
    let embedUrl: String?
    let shareToken: String?
    let expiresAt: String?
    let hubBase: String?
    let deviceId: Int?
    let error: String?
  }

  /// https only, like a LIVE page.
  public static func exchangeURL(_ raw: String) -> URL? { AttachmentPolicy.liveURL(raw) }

  /// The page to load: the token rides in the fragment, never in a query string.
  public static func liveURL(for session: Session) -> URL? {
    guard let allowed = AttachmentPolicy.liveURL(session.embedURL),
      var parts = URLComponents(url: allowed, resolvingAgainstBaseURL: false)
    else { return nil }
    parts.fragment = nil
    guard let base = parts.url?.absoluteString,
      let encoded = session.shareToken.addingPercentEncoding(withAllowedCharacters: unreserved)
    else { return nil }
    return URL(string: base + "#t=" + encoded)
  }

  // encodeURIComponent leaves A-Z a-z 0-9 - _ . ! ~ * ' ( )
  private static let unreserved = CharacterSet(
    charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")

  private static func date(_ raw: String?) -> Date? {
    guard let raw else { return nil }
    let plain = ISO8601DateFormatter()
    let fractional = ISO8601DateFormatter()
    fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return plain.date(from: raw) ?? fractional.date(from: raw)
  }

  public static func outcome(for response: Response, now: Date = Date()) -> Outcome {
    guard let status = response.status else {
      return Outcome(liveURL: nil, failure: .unavailable, logLine: "live grant exchange failed: network")
    }
    let body = try? JSONDecoder().decode(Body.self, from: response.body)
    if status == 200 {
      if let embed = body?.embedUrl, let token = body?.shareToken, !token.isEmpty,
        let url = liveURL(for: Session(embedURL: embed, shareToken: token))
      {
        let pass = body?.hubBase.flatMap(AttachmentPolicy.liveURL).flatMap { hub in
          body?.deviceId.map { id in
            LivePass(
              shareToken: token, embedURL: embed,
              expiresAt: date(body?.expiresAt) ?? now.addingTimeInterval(defaultLifetime),
              hubBase: hub, deviceID: id)
          }
        }
        return Outcome(liveURL: url, failure: nil, logLine: "live grant exchanged: status=200", pass: pass)
      }
      return Outcome(liveURL: nil, failure: .unavailable, logLine: "live grant exchange: status=200 error=bad-body")
    }
    // Only a short kebab-case code is logged; anything else (a URL, a token) is dropped.
    let code = body?.error.flatMap { $0.count <= 40 && $0.allSatisfy { $0.isLowercase || $0 == "-" } ? $0 : "other" } ?? "none"
    let failure: Failure = status == 410 ? .expired : .unavailable
    return Outcome(liveURL: nil, failure: failure, logLine: "live grant exchange refused: status=\(status) error=\(code)")
  }

  /// Runs the exchange once; `completion` gets the outcome.
  public static func exchange(
    _ url: URL, transport: Transport, now: Date = Date(), completion: @escaping (Outcome) -> Void
  ) {
    transport.post(url, timeout: timeout) { completion(outcome(for: $0, now: now)) }
  }

  /// Short text over the still. Two languages, like `FallbackText`.
  public static func message(
    for failure: Failure, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    switch (failure, italian) {
    case (.expired, true): return "Live scaduta o già aperta"
    case (.expired, false): return "Live expired or already opened"
    case (.unavailable, true): return "Live non disponibile"
    case (.unavailable, false): return "Live unavailable"
    }
  }
}

/// `URLSession` transport: no cookies, no cache, no body, no auth header.
public struct URLSessionLiveGrantTransport: LiveGrant.Transport {
  public init() {}

  public func post(_ url: URL, timeout: TimeInterval, completion: @escaping (LiveGrant.Response) -> Void) {
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: timeout)
    request.httpMethod = "POST"
    // The grant URL is a credential: a redirect is never followed, a 3xx is "unavailable".
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = timeout
    configuration.timeoutIntervalForResource = timeout
    let session = URLSession(configuration: configuration, delegate: NoRedirectDelegate(), delegateQueue: nil)
    session.dataTask(with: request) { data, response, _ in
      session.finishTasksAndInvalidate()
      let status = (response as? HTTPURLResponse)?.statusCode
      completion(LiveGrant.Response(status: status, body: data ?? Data()))
    }.resume()
  }
}

final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}

/// What the content extension does with the grant of the notification now shown.
/// The grant is single-use: at most one exchange per notification id, never when
/// a plain LIVE page is present (the admin test push), and a late answer for a
/// notification that is no longer displayed is dropped.
public struct LiveGrantGate {
  private var exchanged: Set<String> = []
  private var current: String?

  public init() {}

  /// Call when a notification is shown. True when its grant must be exchanged now.
  public mutating func show(id: String, hasLiveURL: Bool, hasGrant: Bool) -> Bool {
    current = id
    guard hasGrant, !hasLiveURL else { return false }
    return exchanged.insert(id).inserted
  }

  /// An answer is applied only while its notification is still the displayed one.
  public func isCurrent(_ id: String) -> Bool { current == id }
}

extension PushPayload {
  /// The first https LIVE_GRANT exchange URL.
  public var liveGrantURL: URL? {
    attachments.lazy
      .filter { $0.mediaType == LiveGrant.mediaType }
      .compactMap { LiveGrant.exchangeURL($0.url) }
      .first
  }
}

extension LiveHandOver {
  public static func grantUserInfoValue(for payload: PushPayload) -> String? {
    payload.liveGrantURL?.absoluteString
  }

  public static func grantURL(fromUserInfo userInfo: [AnyHashable: Any]) -> URL? {
    (userInfo[PushKitUserInfo.liveGrantURL] as? String).flatMap(LiveGrant.exchangeURL)
  }
}
