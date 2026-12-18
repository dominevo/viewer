import Foundation

/// A CONTROLS_GRANT attachment: the hub path `controls/<cameraId>/<deliveryId>` the phone POSTs, with its device
/// credential, to be given a share token for the camera's linked-device controls only (`cameraControls.list` and
/// `.run`). It is a reference, never media: it takes no attachment slot and downloads nothing. The reference lives
/// 24 hours, the token it returns 10 minutes, so an expired pass is simply asked for again. Unlike the live grant it
/// carries no page and no hub origin: the control calls go to the endpoint the request itself went to.
public enum ControlsGrant {
  /// The media type of the attachment; its value is the relative hub path.
  public static let mediaType = "CONTROLS_GRANT"
  public static let timeout: TimeInterval = LiveGrant.timeout
  /// Applies when the hub omits `expiresAt`: shorter than the 10 minutes a token lives.
  static let defaultLifetime: TimeInterval = LiveGrant.defaultLifetime

  private struct Body: Decodable {
    let shareToken: String?
    /// Epoch milliseconds (a JSON number); a value of another shape is "absent", never a failed body.
    let expiresAt: Double?
    let deviceId: Int?

    enum CodingKeys: String, CodingKey { case shareToken, expiresAt, deviceId }

    init(from decoder: Decoder) throws {
      let c = try decoder.container(keyedBy: CodingKeys.self)
      shareToken = try? c.decode(String.self, forKey: .shareToken)
      expiresAt = try? c.decode(Double.self, forKey: .expiresAt)
      deviceId = try? c.decode(Int.self, forKey: .deviceId)
    }
  }

  /// `controls/<cameraId>/<deliveryId>`: the only shape a controls reference has.
  public static func segments(of path: String) -> [String]? {
    guard let parts = HubRoute.segments(of: path), parts.count == 3, parts[0] == "controls" else { return nil }
    return parts
  }

  public static func request(path: String, credentials: ApiCredentials) -> URLRequest? {
    segments(of: path).flatMap {
      HubRoute.request(.pipelineAnalytics, segments: $0, method: "POST", credentials: credentials, timeout: timeout)
    }
  }

  /// The camera a reference names, so lines before the answer are tagged.
  public static func deviceId(fromPath path: String) -> Int? {
    guard let parts = segments(of: path), let id = Int(parts[1]), id >= 0 else { return nil }
    return id
  }

  /// A 200 gives a pass whose hub base is the endpoint the exchange went to; a refusal gives no pass. 404 (unknown,
  /// expired) is final for the reference; every other refusal is "not now". Logs carry a status and a reason word.
  public static func outcome(
    for response: LiveGrant.Response, endpoint: URL, now: Date = Date()
  ) -> LiveGrant.Outcome {
    guard let status = response.status else {
      return LiveGrant.Outcome(liveURL: nil, failure: .unavailable, logLine: "controls grant exchange failed: network")
    }
    if status == 200 {
      let body = try? JSONDecoder().decode(Body.self, from: response.body)
      guard let token = body?.shareToken, !token.isEmpty, let device = body?.deviceId else {
        return LiveGrant.Outcome(
          liveURL: nil, failure: .unavailable, logLine: "controls grant exchange: status=200 error=bad-body")
      }
      let pass = LivePass(
        shareToken: token, embedURL: "",
        expiresAt: body?.expiresAt.map { Date(timeIntervalSince1970: $0 / 1000) } ?? now.addingTimeInterval(defaultLifetime),
        hubBase: endpoint, deviceID: device)
      return LiveGrant.Outcome(
        liveURL: nil, failure: nil, logLine: "controls grant exchanged: status=200", pass: pass)
    }
    let refusal = HubRefusal.of(status: status, body: response.body)
    return LiveGrant.Outcome(
      liveURL: nil, failure: refusal == .gone ? .gone : .unavailable,
      logLine: "controls grant exchange refused: status=\(status) reason=\(refusal.logReason)", refusal: refusal)
  }

  public static func exchange(
    _ request: URLRequest, endpoint: URL, transport: LiveGrant.Transport, now: Date = Date(),
    completion: @escaping (LiveGrant.Outcome) -> Void
  ) {
    transport.post(request) { completion(outcome(for: $0, endpoint: endpoint, now: now)) }
  }

  /// Which pass the control chips use: the controls reference's, when the push carries one; else the live pass
  /// (a hub that predates the reference). The live reference then drives the live view only.
  public enum Source: Equatable {
    case controls(path: String)
    case live(path: String)
  }

  public static func source(controlsPath: String?, livePath: String?) -> Source? {
    if let controlsPath { return .controls(path: controlsPath) }
    return livePath.map { .live(path: $0) }
  }
}

extension PushPayload {
  /// The first well-formed CONTROLS_GRANT path.
  public var controlsGrantPath: String? {
    attachments.lazy
      .filter { $0.mediaType == ControlsGrant.mediaType }
      .first { ControlsGrant.segments(of: $0.value) != nil }?.value
  }
}

/// The hand-over of the controls reference between the two extensions, like `LiveHandOver`.
public enum ControlsHandOver {
  public static func userInfoValue(for payload: PushPayload) -> String? { payload.controlsGrantPath }

  public static func path(fromUserInfo userInfo: [AnyHashable: Any]) -> String? {
    (userInfo[PushKitUserInfo.controlsGrantPath] as? String).flatMap { ControlsGrant.segments(of: $0) == nil ? nil : $0 }
  }
}

/// When a controls pass is asked for again. One renewal per stretch without a good answer: the first expiry or 401
/// renews, a second one before any list has answered goes to `unavailable`, so a hub that keeps refusing cannot loop.
public struct ControlsPassRenewal: Equatable {
  public enum Decision: Equatable {
    case renew
    case unavailable
  }

  private var renewed = false

  public init() {}

  /// The pass expired or the hub refused it. `canRenew` is false when the push has no controls reference.
  public mutating func onPassLost(canRenew: Bool) -> Decision {
    guard canRenew, !renewed else { return .unavailable }
    renewed = true
    return .renew
  }

  /// A list answered: the renewed pass (or the first one) works.
  public mutating func onListed() { renewed = false }

  /// A new notification.
  public mutating func reset() { renewed = false }

  /// Whether a renewal is outstanding (a refusal now is the second one).
  public var hasRenewed: Bool { renewed }
}
