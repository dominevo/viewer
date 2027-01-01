import Foundation
import UserNotifications

/// What an action did. `openApp` means a pending intent is stored and the
/// response should be forwarded so the system brings the app forward.
public enum ActionOutcome: Equatable {
  case completed
  case openApp
  case failed(String)
  case ignored(String)

  public var forwardsToApp: Bool { self == .openApp }
}

public struct HTTPResponse: Equatable {
  public let status: Int
  public let body: Data
  public init(status: Int, body: Data) {
    self.status = status
    self.body = body
  }
}

public protocol HTTPSending {
  /// The HTTP status code; throws when no response arrived.
  func send(_ request: URLRequest) async throws -> Int
  /// Status and body. A sender that only knows `send` answers with an empty body.
  func exchange(_ request: URLRequest) async throws -> HTTPResponse
}

extension HTTPSending {
  public func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    HTTPResponse(status: try await send(request), body: Data())
  }
}

public struct URLSessionHTTP: HTTPSending {
  let session: URLSession

  /// One session for the whole process: a widget refresh asks the same hub several times, and a session of its own per
  /// request would open a connection (and a TLS handshake) for each. Same configuration as `makeSession`.
  public static let processSession = makeSession()

  public init(session: URLSession = URLSessionHTTP.processSession) {
    self.session = session
  }

  /// How many connections a session opens to one hub before a request waits in the phone for another one's answer
  /// (planning#1819). The system default is a handful, and one command holds a connection until the hub answered it: a few
  /// slow commands, or a slow reload of the widgets, would hold the next tap. Only over HTTP/1.1; HTTP/2 shares one connection.
  public static let connectionsPerHub = 16

  /// No cookies, no cache, no disk trace of a signed URL.
  public static func makeSession(request: TimeInterval = 15, resource: TimeInterval = 20) -> URLSession {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForRequest = request
    configuration.timeoutIntervalForResource = resource
    configuration.httpMaximumConnectionsPerHost = connectionsPerHub
    return URLSession(configuration: configuration)
  }

  public func send(_ request: URLRequest) async throws -> Int {
    try await exchange(request).status
  }

  public func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    let (data, response) = try await session.data(for: request)
    return HTTPResponse(status: (response as? HTTPURLResponse)?.statusCode ?? 0, body: data)
  }
}

public struct ApiCredentials: Equatable {
  public let endpoint: URL
  public let token: String
  /// Set when the token is a hub EXTENSION credential (planning#1285): scoped to a few read routes, with a life.
  public let expiresAt: Date?
  /// When it was loaded. What is read with it is kept only if its hub was not signed out since (`SlotCaches.writeMediaCache`).
  public let loadedAt: Date
  public init(endpoint: URL, token: String, expiresAt: Date? = nil, loadedAt: Date = Date()) {
    self.endpoint = endpoint
    self.token = token
    self.expiresAt = expiresAt
    self.loadedAt = loadedAt
  }

  /// The same credential, whenever it was loaded.
  public static func == (left: ApiCredentials, right: ApiCredentials) -> Bool {
    left.endpoint == right.endpoint && left.token == right.token && left.expiresAt == right.expiresAt
  }

  public var isExtensionCredential: Bool { expiresAt != nil }

  public func isExpired(at now: Date) -> Bool { expiresAt.map { $0 <= now } ?? false }

  /// What is in the slot, whatever kind (read only: a refresh in an extension would race the app).
  public static func stored(config: PushKitConfig, slot: PushSlot) -> ApiCredentials? {
    stored(from: RegistrationStore(config: config, slot: slot))
  }

  static func stored(from registration: RegistrationStore) -> ApiCredentials? {
    // Before the keychain is read: a sign-out right after that read is later than this.
    let loadedAt = Date()
    guard let token = (try? registration.accessToken()) ?? nil, let endpoint = (try? registration.apiEndpoint()) ?? nil,
      let url = URL(string: endpoint), AttachmentPolicy.isDownloadable(url)
    else { return nil }
    return ApiCredentials(endpoint: url, token: token, expiresAt: (try? registration.credentialExpiresAt()) ?? nil, loadedAt: loadedAt)
  }

  /// What the notification API buttons (`/api/v1/...`) may use: an extension credential is NOT an API token, so a slot
  /// holding one yields nothing here and those buttons behave exactly as before the credential existed.
  public static func storedForApiActions(config: PushKitConfig, slot: PushSlot) -> ApiCredentials? {
    storedForApiActions(from: RegistrationStore(config: config, slot: slot))
  }

  static func storedForApiActions(from registration: RegistrationStore) -> ApiCredentials? {
    guard let stored = stored(from: registration), !stored.isExtensionCredential else { return nil }
    return stored
  }
}

/// Runs a button in whichever process received the tap: the content extension
/// or the app. One implementation, so the two cannot disagree.
///
/// The completion of `respond` runs only AFTER the work finished. The system
/// ends the content extension as soon as its completion option is returned, so
/// answering early would cancel an in-flight request.
public final class ActionExecutor {
  private let intents: PendingIntentStore?
  private let http: HTTPSending
  private let credentials: ApiCredentials?
  /// The credentials of the slot that opened a notification, when it names one.
  private let credentialsForSlot: ((PushSlot) -> ApiCredentials?)?
  /// The device credential a rule button's POST carries, by slot (an extension credential is fine here, unlike for
  /// the notification API buttons).
  private let hubCredentialsForSlot: ((PushSlot?) -> ApiCredentials?)?
  /// Acts on a slot's credential when the hub refuses it on a rule button (planning#1285).
  private let onCredentialRefused: ((PushSlot?, CredentialRefusal, String) -> Void)?
  private let log: PushKitLog?
  private let now: () -> Date
  /// Takes delivered notifications off the screen by request id.
  private let removeDelivered: ([String]) -> Void

  public init(
    intents: PendingIntentStore?, http: HTTPSending, credentials: ApiCredentials?, log: PushKitLog? = nil,
    now: @escaping () -> Date = Date.init, credentialsForSlot: ((PushSlot) -> ApiCredentials?)? = nil,
    hubCredentialsForSlot: ((PushSlot?) -> ApiCredentials?)? = nil,
    onCredentialRefused: ((PushSlot?, CredentialRefusal, String) -> Void)? = nil,
    removeDelivered: @escaping ([String]) -> Void = { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: $0) }
  ) {
    self.removeDelivered = removeDelivered
    self.hubCredentialsForSlot = hubCredentialsForSlot
    self.onCredentialRefused = onCredentialRefused
    self.credentialsForSlot = credentialsForSlot
    self.intents = intents
    self.http = http
    self.credentials = credentials
    self.log = log
    self.now = now
  }

  /// The real wiring for an extension or the app. Tokens are only READ here;
  /// a refresh in an extension would race the session the app owns.
  public static func live(config: PushKitConfig, log: PushKitLog?) -> ActionExecutor {
    func credentials(_ slot: PushSlot) -> ApiCredentials? { ApiCredentials.storedForApiActions(config: config, slot: slot) }
    return ActionExecutor(
      intents: PendingIntentStore(config: config), http: URLSessionHTTP(), credentials: credentials(.legacy), log: log,
      credentialsForSlot: credentials,
      hubCredentialsForSlot: { ApiCredentials.stored(config: config, slot: $0 ?? .legacy) },
      onCredentialRefused: { slot, refusal, token in
        RegistrationStore(config: config, slot: slot ?? .legacy).credentialRefused()(refusal, token)
      })
  }

  public func respond(
    actionIdentifier: String, userInfo: [AnyHashable: Any], requestIdentifier: String? = nil,
    completion: @escaping (ActionOutcome) -> Void
  ) {
    Task {
      let outcome = await self.outcome(
        actionIdentifier: actionIdentifier, userInfo: userInfo, requestIdentifier: requestIdentifier)
      completion(outcome)
    }
  }

  public func outcome(actionIdentifier: String, userInfo: [AnyHashable: Any], requestIdentifier: String? = nil) async -> ActionOutcome {
    if let handled = alreadyHandled(actionIdentifier: actionIdentifier, requestIdentifier: requestIdentifier) {
      log?.info("an action the extension already handled is not run again", ["id": actionIdentifier])
      return handled
    }
    let notificationId = Self.notificationId(userInfo)
    let tapURL = userInfo[PushKitUserInfo.tapURL] as? String
    switch actionIdentifier {
    case UNNotificationDismissActionIdentifier:
      return .ignored("dismissed")
    // "Mute" reaches here only from a list the system drew with no view of ours: the notification opens, nothing is muted.
    case UNNotificationDefaultActionIdentifier, MuteGroup.openId:
      return open(url: tapURL, notificationId: notificationId, requestIdentifier: requestIdentifier, action: actionIdentifier)
    default:
      guard let button = ButtonRecord.find(identifier: actionIdentifier, in: userInfo) else {
        log?.warning("a tapped button is not in the notification", ["id": actionIdentifier])
        return .ignored("unknown-button")
      }
      return await execute(
        button.action, notificationId: notificationId, tapURL: tapURL, requestIdentifier: requestIdentifier,
        actionIdentifier: actionIdentifier, slot: (userInfo[PushKitUserInfo.slot] as? String).map { PushSlot(id: $0) },
        pushAction: PushActionAccess(userInfo: userInfo))
    }
  }

  public func execute(_ action: ActionModel, notificationId: String?, tapURL: String?, requestIdentifier: String? = nil,
    actionIdentifier: String? = nil, slot: PushSlot? = nil, pushAction: PushActionAccess? = nil
  ) async -> ActionOutcome {
    if action.typed, action.type != .openNotification {
      return await executeTyped(
        action, notificationId: notificationId, access: pushAction, requestIdentifier: requestIdentifier)
    }
    // A notification that names its slot is served by that slot's token or by none, never by another's.
    let credentials = slot.flatMap { named in credentialsForSlot?(named) ?? nil } ?? (slot == nil ? self.credentials : nil)
    switch action.resolve(hasToken: credentials != nil) {
    case .open(let id):
      return open(url: tapURL, notificationId: id, requestIdentifier: requestIdentifier, action: actionIdentifier)
    case .navigate(let destination):
      return open(
        url: destination, notificationId: notificationId, requestIdentifier: requestIdentifier, action: actionIdentifier)
    case .ruleAction(let code):
      return await runRule(code, notificationId: notificationId, slot: slot)
    case .backgroundCall(let call):
      var request = URLRequest(url: call.url)
      request.httpMethod = call.method
      // No body, no Content-Type, no token: the signature in the URL is the authority.
      return await run(request, label: "background-call", host: call.url.host)
    case .api(let type, let value):
      guard let credentials = credentials, let request = apiRequest(type, value, notificationId, credentials) else {
        log?.warning("an api action cannot run here", ["type": type.rawValue])
        return .ignored("unsupported")
      }
      return await run(request, label: type.rawValue, host: credentials.endpoint.host)
    case .hubAction:
      return .ignored(ResolvedAction.Reason.hubAccessRequired.rawValue)
    case .unavailable(let reason):
      log?.warning("an action is unavailable", ["type": action.type.rawValue, "reason": reason.rawValue])
      return .ignored(reason.rawValue)
    }
  }

  /// The outcome of a rule button whose request never left the phone.
  public static let notSentReason = "not-sent"
  /// There is no credential, or no delivery, to send a rule button with.
  public static let noCredentialsReason = "no-credentials"

  /// The one request of a rule button: `POST action/<dlv>/<code>` with a device credential. The watch builds the same.
  public static func ruleRequest(code: String, notificationId: String?, credentials: ApiCredentials) -> URLRequest? {
    guard let notificationId, HubRoute.isDeliveryRef(notificationId) else { return nil }
    return HubRoute.request(
      .pipelineAnalytics, segments: ["action", notificationId, code], method: "POST", credentials: credentials, timeout: 15)
  }

  /// What the hub's answer to it means: 200 is done, anything else is the refusal's word.
  public static func ruleOutcome(status: Int, body: Data) -> ActionOutcome {
    status == 200 ? .completed : .failed(HubRefusal.of(status: status, body: body).logReason)
  }

  /// A rule button: `POST action/<dlv>/<code>` with the device credential. 200 is done; a 404/410 (gone), a
  /// 409 (already used, or refused with the action's own reason), a 401 and the rest are a visible failure, never
  /// retried here.
  private func runRule(_ code: String, notificationId: String?, slot: PushSlot?) async -> ActionOutcome {
    guard let credentials = hubCredentialsForSlot?(slot),
      let request = Self.ruleRequest(code: code, notificationId: notificationId, credentials: credentials)
    else {
      log?.warning("a rule action cannot run here", ["reason": "no-credentials-or-delivery"])
      return .failed(Self.noCredentialsReason)
    }
    do {
      let response = try await http.exchange(request)
      if response.status == 200 {
        log?.info("rule action finished", ["host": credentials.endpoint.host ?? "", "status": 200])
        return .completed
      }
      let refusal = HubRefusal.of(status: response.status, body: response.body)
      refusal.reportRefusal(token: credentials.token) { self.onCredentialRefused?(slot, $0, $1) }
      log?.warning("the hub refused a rule action", ["status": response.status, "reason": refusal.logReason])
      return Self.ruleOutcome(status: response.status, body: response.body)
    } catch {
      let notSent = PushActionAccess.neverLeft(error)
      log?.warning("rule action request failed", ["reason": PushActionAccess.category(of: error), "sent": notSent ? "no" : "maybe"])
      return .failed(notSent ? Self.notSentReason : "network")
    }
  }

  /// A typed action: one POST to the hub with the notification's own capability, no stored token.
  private func executeTyped(
    _ action: ActionModel, notificationId: String?, access: PushActionAccess?, requestIdentifier: String?
  ) async -> ActionOutcome {
    let outcome = await sendTyped(action, notificationId: notificationId, access: access)
    // The notification goes whatever the call said: a delete the hub refused must not leave a dead banner.
    if action.type == .delete, let id = requestIdentifier { removeDelivered([id]) }
    return outcome
  }

  private func sendTyped(_ action: ActionModel, notificationId: String?, access: PushActionAccess?) async
    -> ActionOutcome
  {
    guard let access = access, let notificationId = notificationId, HubRoute.isDeliveryRef(notificationId),
      case .hubAction(let type, let minutes) = action.resolve(hasToken: false, hasHubAccess: true),
      let url = URL(string: access.hub + PushActionRoute.path)
    else {
      log?.warning("a typed action cannot run here", ["type": action.type.rawValue, "reason": ResolvedAction.Reason.hubAccessRequired.rawValue])
      return .ignored(ResolvedAction.Reason.hubAccessRequired.rawValue)
    }
    var body: [String: Any] = ["n": notificationId, "k": access.key, "t": type.rawValue]
    if let minutes = minutes, type == .snooze || type == .postpone { body["v"] = minutes }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    do {
      let response = try await http.exchange(request)
      log?.info("action finished", ["action": type.rawValue, "host": url.host ?? "", "status": response.status])
      guard (200..<300).contains(response.status) else {
        log?.warning("the hub refused a typed action", ["action": type.rawValue, "status": response.status])
        // A rate limit is a transient refusal, handled like a lost connection.
        return .failed(response.status == 429 ? "network" : "http-\(response.status)")
      }
      let answer = (try? JSONSerialization.jsonObject(with: response.body)) as? [String: Any]
      if answer?["ok"] as? Bool == false {
        let reason = (answer?["reason"] as? String) ?? "unknown"
        log?.warning("the hub did not apply a typed action", ["action": type.rawValue, "reason": reason])
        return .failed("rejected-\(reason)")
      }
      return .completed
    } catch {
      log?.warning("action request failed", ["action": type.rawValue, "host": url.host ?? "", "reason": PushActionAccess.category(of: error)])
      return .failed("network")
    }
  }

  /// A response the other process (the extension, before it forwarded the action to the app)
  /// already turned into an intent: the same action on the same request, fresh. Writing again
  /// from the app's copy of the notification would overwrite the extension's decision.
  private func alreadyHandled(actionIdentifier: String, requestIdentifier: String?) -> ActionOutcome? {
    guard let rid = requestIdentifier, let existing = intents?.peek(now: now()) else { return nil }
    return existing.requestIdentifier == rid && existing.handledAction == actionIdentifier ? .openApp : nil
  }

  private func open(url: String?, notificationId: String?, requestIdentifier: String?, action: String?) -> ActionOutcome {
    guard let intents = intents else { return .failed("no-shared-store") }
    intents.write(PendingIntent(
        url: url, notificationId: notificationId, requestIdentifier: requestIdentifier, handledAction: action,
        at: now()))
    return .openApp
  }

  private func run(_ request: URLRequest, label: String, host: String?) async -> ActionOutcome {
    do {
      let status = try await http.send(request)
      log?.info("action finished", ["action": label, "host": host ?? "", "status": status])
      return (200..<300).contains(status) ? .completed : .failed("http-\(status)")
    } catch {
      log?.warning("action request failed", ["action": label, "host": host ?? "", "reason": "\(error)"])
      return .failed("network")
    }
  }

  private func apiRequest(_ type: ActionType, _ value: String, _ notificationId: String?, _ credentials: ApiCredentials)
    -> URLRequest?
  {
    let base = credentials.endpoint.absoluteString.hasSuffix("/")
      ? String(credentials.endpoint.absoluteString.dropLast()) : credentials.endpoint.absoluteString
    let method: String
    let path: String
    switch type {
    case .markAsRead:
      guard let id = notificationId else { return nil }
      (method, path) = ("PATCH", "/api/v1/notifications/\(id)/read")
    case .delete:
      guard let id = notificationId else { return nil }
      (method, path) = ("DELETE", "/api/v1/notifications/\(id)")
    case .webhook:
      guard let component = value.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) else { return nil }
      (method, path) = ("POST", "/api/v1/webhooks/\(component)/execute")
    default:
      return nil
    }
    guard let url = URL(string: base + path) else { return nil }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
    return request
  }

  public static func notificationId(_ userInfo: [AnyHashable: Any]) -> String? {
    ((userInfo["nid"] ?? userInfo["n"]) as? String).flatMap { $0.isEmpty ? nil : PushPayload.normalizeUUID($0) }
  }
}

/// Where and with what a typed action is sent: both travel in the notification's `userInfo`.
public struct PushActionAccess: Equatable {
  public let hub: String
  public let key: String

  public init?(hub: String?, key: String?) {
    guard let hub = hub, let key = key, !key.isEmpty, let url = URL(string: hub), url.scheme?.lowercased() == "https",
      url.host?.isEmpty == false
    else { return nil }
    self.hub = hub.hasSuffix("/") ? String(hub.dropLast()) : hub
    self.key = key
  }

  /// A reason category for the log; the error text itself may carry a URL.
  public static func category(of error: Error) -> String {
    guard let code = (error as? URLError)?.code else { return "other" }
    switch code {
    case .timedOut: return "timeout"
    case .notConnectedToInternet, .networkConnectionLost, .cannotFindHost, .cannotConnectToHost, .dnsLookupFailed,
      .dataNotAllowed, .internationalRoamingOff:
      return "offline"
    case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
      .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid, .clientCertificateRejected,
      .clientCertificateRequired:
      return "tls"
    default: return "other"
    }
  }

  /// Whether the error proves that no connection to the hub was made, so nothing was sent. A connection lost or a timeout
  /// proves nothing.
  static func neverLeft(_ error: Error) -> Bool { (error as? URLError).map { neverLeft($0.code) } ?? false }

  public static func neverLeft(_ code: URLError.Code) -> Bool {
    [
      .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff, .cannotFindHost, .dnsLookupFailed, .cannotConnectToHost,
    ].contains(code)
  }

  public init?(userInfo: [AnyHashable: Any]) {
    self.init(hub: userInfo[PushKitUserInfo.hub] as? String, key: userInfo[PushKitUserInfo.capability] as? String)
  }
}
