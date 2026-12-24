import Foundation

// Loading the content area of an expanded notification (planning#1502): the exchange is the controls one (`GET
// controls/<dlv>`, the same namespace, the device credential as the bearer, no pass), on the route `content/<dlv>`.
// The state is a pure machine: the view controller owns one, asks it for a ticket and gives every answer back with it, so
// an answer that arrives after the notification was replaced changes nothing.

public struct NotificationContentLoad: Equatable {
  public enum Phase: Equatable {
    /// No content: the push carries none (the normal case), or the notification was replaced.
    case none
    case loading
    case shown(NotificationContent)
    case refused(ContentRefusal)
  }

  /// One read. An answer carries the ticket of the read that asked for it.
  public struct Ticket: Equatable {
    fileprivate let generation: Int
  }

  public private(set) var phase: Phase = .none
  private var generation = 0

  public init() {}

  /// A notification came up. nil `reference` means it carries no content: nothing is asked and nothing is drawn. Without a
  /// credential the area is refused at once. Otherwise the ticket of the read to make.
  public mutating func begin(reference: String?, hasCredentials: Bool) -> Ticket? {
    generation += 1
    guard reference != nil else {
      phase = .none
      return nil
    }
    guard hasCredentials else {
      phase = .refused(.noCredentials)
      return nil
    }
    phase = .loading
    return Ticket(generation: generation)
  }

  /// The answer of a read. False, and nothing changes, when the read is not the current one.
  @discardableResult
  public mutating func finish(_ ticket: Ticket, _ result: Result<NotificationContent, ContentRefusal>) -> Bool {
    guard ticket.generation == generation, phase == .loading else { return false }
    switch result {
    case .success(let content): phase = .shown(content)
    case .failure(let reason): phase = .refused(reason)
    }
    generation += 1
    return true
  }

  /// The notification on screen was replaced or went away: any read in flight is stale.
  public mutating func replaced() {
    generation += 1
    phase = .none
  }
}

public enum NotificationContentClient {
  public static let timeout: TimeInterval = ControlsPreview.timeout

  /// `content/<dlv>`: the only shape a content reference has.
  public static func segments(of path: String) -> [String]? {
    guard let parts = HubRoute.segments(of: path), parts.count == 2, parts[0] == "content", HubRoute.isDeliveryRef(parts[1])
    else { return nil }
    return parts
  }

  public static func request(path: String, credentials: ApiCredentials) -> URLRequest? {
    segments(of: path).flatMap {
      HubRoute.request(.pipelineAnalytics, segments: $0, method: "GET", credentials: credentials, timeout: timeout)
    }
  }

  /// What an answer is: a 200 that decodes is the content, everything else is a named refusal. The hub's own words are not
  /// read (they never reach a log); the status decides.
  public static func outcome(for response: LiveGrant.Response) -> Result<NotificationContent, ContentRefusal> {
    guard let status = response.status else { return .failure(.unavailable) }
    switch status {
    case 200: return response.overCap ? .failure(.tooLarge) : NotificationContentWire.decode(response.body)
    case 401: return .failure(.unauthorized)
    case 403: return .failure(.noAccess)
    case 404, 410: return .failure(.gone)
    case 405: return .failure(.unsupportedHub)
    default: return .failure(.unavailable)
    }
  }

  /// One read. A 401 is the credential and is reported once to `onCredentialRefused`, like every hub call of the extension.
  /// `store` takes the bytes of an answer that is a content, before `completion`; it never hears of a refusal.
  public static func load(
    path: String, credentials: ApiCredentials, transport: CameraControls.Transport,
    onCredentialRefused: CredentialRefusedHandler? = nil, store: ((Data) -> Void)? = nil,
    completion: @escaping (Result<NotificationContent, ContentRefusal>) -> Void
  ) {
    guard let request = request(path: path, credentials: credentials) else { return completion(.failure(.unavailable)) }
    // The transfer is cut at the cap the decoder would refuse the body at anyway.
    transport.send(request, maxBodyBytes: NotificationContentLimits.maxBytes) { response in
      if response.status == 401 {
        HubRefusal.of(status: 401, body: response.body).reportRefusal(token: credentials.token, to: onCredentialRefused)
      }
      let result = outcome(for: response)
      if case .success = result { store?(response.body) }
      completion(result)
    }
  }
}
