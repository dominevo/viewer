import Foundation

/// A LIVE_GRANT attachment: the hub path `live/<dlv>` the phone GETs, with its device credential,
/// to be given a view-only live page (planning#1439). The hub answers a stateless token of ONE camera (600 s,
/// `{deviceId, talk, token, expiresAt, embedUrl, hubBase}`), so a repeat within the window is harmless and nothing
/// here is single-use; the token is never logged. A rule whose live transport is HLS adds `liveTransport: "hls"`
/// and `hls: {sessionPath, profile}` (`LiveHls`); the page is in the answer either way, as the fallback.
public enum LiveGrant {
  /// The media type of the attachment; its value is the relative hub path.
  public static let mediaType = "LIVE_GRANT"
  /// Request timeout, seconds. A 4xx is final: nothing asks again until the view is shown again.
  public static let timeout: TimeInterval = 10

  /// What the hub answered.
  public struct Session: Equatable {
    public let embedURL: String
    public let shareToken: String
  }

  public enum Failure: Equatable {
    /// 404 unknown|expired, 410: the delivery is gone; the view says it is no longer available.
    case gone
    /// Anything else: a refused credential, 403, 409, 503, a bad body, the network, a timeout.
    case unavailable
  }

  /// Raw transport result: a status and body, or nil status for a network failure.
  public struct Response {
    public let status: Int?
    public let body: Data
    /// The body was declared or received over the cap the caller named and the transfer was cut: `body` is empty.
    public let overCap: Bool
    public init(status: Int?, body: Data, overCap: Bool = false) {
      self.status = status
      self.body = body
      self.overCap = overCap
    }
  }

  /// The HTTP layer, stubbed in tests.
  public protocol Transport {
    func get(_ request: URLRequest, completion: @escaping (Response) -> Void)
  }

  public struct Outcome: Equatable {
    public let liveURL: URL?
    public let failure: Failure?
    /// Status and error code only; never the URL, query or token.
    public let logLine: String
    /// The token for the control chips, when the hub sent a usable hub origin.
    public let pass: LivePass?
    /// A redacted line worth a warning (the hub origin did not match the grant's).
    public let warning: String?
    /// What the hub refused with, when it did: the broker tells the credential slot about a 401.
    public let refusal: HubRefusal?
    /// The pass came from the keychain: no exchange happened (the open timeline names its source).
    public let fromCache: Bool
    /// What the answer asked the live pane to play: the page, or the HLS session it offered.
    public let transport: LiveHls.Decision

    public init(
      liveURL: URL?, failure: Failure?, logLine: String, pass: LivePass? = nil, warning: String? = nil,
      refusal: HubRefusal? = nil, fromCache: Bool = false, transport: LiveHls.Decision = .page(skipped: nil)
    ) {
      self.fromCache = fromCache
      self.transport = transport
      self.refusal = refusal
      self.liveURL = liveURL
      self.failure = failure
      self.logLine = logLine
      self.pass = pass
      self.warning = warning
    }

    /// A pass read back from the keychain: no exchange happened.
    static func cached(_ pass: LivePass) -> Outcome {
      Outcome(
        liveURL: LiveGrant.liveURL(for: Session(embedURL: pass.embedURL, shareToken: pass.shareToken)),
        failure: nil, logLine: "live pass from cache", pass: pass, fromCache: true,
        transport: pass.hls.map { .hls($0) } ?? .page(skipped: nil))
    }
  }

  /// Applies when the hub omits `expiresAt`: shorter than the 10 minutes a token lives.
  static let defaultLifetime: TimeInterval = 540

  private struct Body: Decodable {
    let embedUrl: String?
    let token: String?
    /// Epoch milliseconds (a JSON number); a value of another shape is "absent", never a failed body.
    let expiresAt: Double?
    let hubBase: String?
    let deviceId: Int?
    let liveTransport: String?
    let hls: Hls?

    /// Every field optional: an offer that is not whole is judged by `LiveHls.decision`, never a failed body.
    struct Hls: Decodable {
      let sessionPath: String?
      let profile: String?

      enum CodingKeys: String, CodingKey { case sessionPath, profile }

      init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessionPath = try? c.decode(String.self, forKey: .sessionPath)
        profile = try? c.decode(String.self, forKey: .profile)
      }
    }

    enum CodingKeys: String, CodingKey { case embedUrl, token, expiresAt, hubBase, deviceId, liveTransport, hls }

    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      embedUrl = try? c.decode(String.self, forKey: .embedUrl)
      token = try? c.decode(String.self, forKey: .token)
      expiresAt = try? c.decode(Double.self, forKey: .expiresAt)
      hubBase = try? c.decode(String.self, forKey: .hubBase)
      deviceId = try? c.decode(Int.self, forKey: .deviceId)
      liveTransport = try? c.decode(String.self, forKey: .liveTransport)
      hls = try? c.decode(Hls.self, forKey: .hls)
    }
  }

  /// `live/<dlv>`, or `live/<dlv>/2` for the second camera of the delivery: the only shapes a grant path has. The camera is
  /// the hub's to resolve, never spelled in the path.
  public static func segments(of path: String) -> [String]? {
    guard let parts = HubRoute.segments(of: path), parts.count >= 2, parts[0] == "live", HubRoute.isDeliveryRef(parts[1]),
      parts.count == 2 || (parts.count == 3 && parts[2] == "2")
    else { return nil }
    return parts
  }

  public static func request(path: String, credentials: ApiCredentials) -> URLRequest? {
    segments(of: path).flatMap {
      HubRoute.request(.pipelineAnalytics, segments: $0, method: "GET", credentials: credentials, timeout: timeout)
    }
  }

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

  /// The hub origin the control calls may go to: the origin of the live page the same answer carries (https),
  /// with the hub's path prefix and nothing else. The hub builds both from its PUBLIC endpoint, which can differ
  /// from the address the app registered (a LAN address): comparing with the registered one would switch the
  /// controls off for every phone registered on the LAN. Anywhere else the share token would go to a stranger.
  static func trustedHubBase(_ raw: String?, embed: URL?) -> URL? {
    guard let raw, let embed, let candidate = AttachmentPolicy.liveURL(raw),
      AttachmentPolicy.isSameOrigin(candidate, as: embed),
      var parts = URLComponents(url: candidate, resolvingAgainstBaseURL: false)
    else { return nil }
    parts.query = nil
    parts.fragment = nil
    return parts.url
  }

  public static func outcome(for response: Response, now: Date = Date()) -> Outcome {
    guard let status = response.status else {
      return Outcome(liveURL: nil, failure: .unavailable, logLine: "live grant exchange failed: network")
    }
    let body = try? JSONDecoder().decode(Body.self, from: response.body)
    if status == 200 {
      if let embed = body?.embedUrl, let token = body?.token, !token.isEmpty,
        let url = liveURL(for: Session(embedURL: embed, shareToken: token))
      {
        let hub = trustedHubBase(body?.hubBase, embed: url)
        let transport = LiveHls.decision(
          liveTransport: body?.liveTransport, sessionPath: body?.hls?.sessionPath, profile: body?.hls?.profile,
          deviceId: body?.deviceId)
        var offer: LiveHls.Offer?
        if case .hls(let found) = transport { offer = found }
        let pass = hub.flatMap { hub in
          body?.deviceId.map { id in
            LivePass(
              shareToken: token, embedURL: embed,
              expiresAt: body?.expiresAt.map { Date(timeIntervalSince1970: $0 / 1000) }
                ?? now.addingTimeInterval(defaultLifetime),
              hubBase: hub, deviceID: id, hls: offer)
          }
        }
        let offOrigin = body?.hubBase != nil && hub == nil
        return Outcome(
          liveURL: url, failure: nil, logLine: "live grant exchanged: status=200", pass: pass,
          warning: offOrigin ? "live grant: hub origin is not the live page's; controls off" : nil,
          transport: transport)
      }
      return Outcome(liveURL: nil, failure: .unavailable, logLine: "live grant exchange: status=200 error=bad-body")
    }
    // Only the hub's short reason words are logged (`HubRefusal`); anything else in the body is dropped.
    let refusal = HubRefusal.of(status: status, body: response.body)
    let failure: Failure = refusal == .gone ? .gone : .unavailable
    return Outcome(
      liveURL: nil, failure: failure, logLine: "live grant exchange refused: status=\(status) reason=\(refusal.logReason)",
      refusal: refusal)
  }

  /// Runs one GET; `completion` gets the outcome. The request's own URL is the origin the hub base is checked against.
  public static func exchange(
    _ request: URLRequest, transport: Transport, now: Date = Date(), completion: @escaping (Outcome) -> Void
  ) {
    transport.get(request) { completion(outcome(for: $0, now: now)) }
  }

  /// Short text over the still. Two languages, like `FallbackText`.
  public static func message(
    for failure: Failure, preferredLanguages: [String] = Locale.preferredLanguages
  ) -> String {
    let italian = preferredLanguages.first.map { $0.lowercased().hasPrefix("it") } ?? false
    switch (failure, italian) {
    case (.gone, true): return "Live non più disponibile"
    case (.gone, false): return "Live no longer available"
    case (.unavailable, true): return "Live non disponibile"
    case (.unavailable, false): return "Live unavailable"
    }
  }
}

/// `URLSession` transport: no cookies, no cache, no redirect (the bearer stays on the hub).
public struct URLSessionLiveGrantTransport: LiveGrant.Transport {
  public init() {}

  public func get(_ request: URLRequest, completion: @escaping (LiveGrant.Response) -> Void) {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = LiveGrant.timeout
    configuration.timeoutIntervalForResource = LiveGrant.timeout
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

/// What the content extension does with the grant of the notification now shown: ask for the pass at expand unless
/// a plain LIVE page is present (the admin test push), and drop a late answer for a notification that is no longer
/// displayed. Asking again is the broker's business (a valid pass is reused, an expired one is re-requested).
public struct LiveGrantGate {
  private var current: String?

  public init() {}

  /// Call when a notification is shown. True when its pass must be asked for now.
  public mutating func show(id: String, hasLiveURL: Bool, hasGrant: Bool) -> Bool {
    current = id
    return hasGrant && !hasLiveURL
  }

  /// An answer is applied only while its notification is still the displayed one.
  public func isCurrent(_ id: String) -> Bool { current == id }
}

extension PushPayload {
  /// The first well-formed LIVE_GRANT path.
  public var liveGrantPath: String? {
    attachments.lazy
      .filter { $0.mediaType == LiveGrant.mediaType }
      .first { LiveGrant.segments(of: $0.value) != nil }?.value
  }
}

extension LiveHandOver {
  public static func grantUserInfoValue(for payload: PushPayload) -> String? { payload.liveGrantPath }

  public static func grantPath(fromUserInfo userInfo: [AnyHashable: Any]) -> String? {
    (userInfo[PushKitUserInfo.liveGrantPath] as? String).flatMap { LiveGrant.segments(of: $0) == nil ? nil : $0 }
  }
}
