import CryptoKit
import Foundation

/// What native code needs to speak to the relay for one hub's registration: written by the app when it registers, so a start
/// push can be answered without React Native. Nothing in it is a credential: the App Attest key never leaves the Secure Enclave.
public struct LiveRelaySession: Codable, Equatable {
  public let baseUrl: String
  public let relayDeviceId: String
  public let appAttestKeyId: String

  public init(baseUrl: String, relayDeviceId: String, appAttestKeyId: String) {
    self.baseUrl = baseUrl
    self.relayDeviceId = relayDeviceId
    self.appAttestKeyId = appAttestKeyId
  }
}

/// One session per slot, in the app's OWN keychain group (`KeychainSecretStore(accessGroup: nil)`): an extension cannot attest.
public struct LiveRelaySessionStore {
  private let config: PushKitConfig
  private let store: SecretStore

  public init(config: PushKitConfig, store: SecretStore) {
    self.config = config
    self.store = store
  }

  private func service(_ slot: PushSlot) -> String { slot.scoped("\(config.servicePrefix)-live-relay") }

  public func read(_ slot: PushSlot) throws -> LiveRelaySession? {
    try store.read(service: service(slot)).flatMap { try? JSONDecoder().decode(LiveRelaySession.self, from: $0) }
  }

  public func write(_ session: LiveRelaySession, slot: PushSlot) throws {
    try store.write(try JSONEncoder().encode(session), service: service(slot))
  }

  public func clear(_ slot: PushSlot) throws { try store.remove(service: service(slot)) }
}

/// The name of an activity on both sides: the relay derives it from the start push, the phone from the attributes it received.
/// Nothing readable is added to the push for it.
public enum LiveActivityId {
  public static func of(sealedAttributes: String) -> String {
    Data(SHA256.hash(data: Data(sealedAttributes.utf8))).base64EncodedString()
      .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }
}

/// One thing to tell the relay.
public enum LiveReport: Equatable {
  case startToken(String)
  case updateToken(activity: String, token: String)
  case ended(activity: String)

  var method: String {
    switch self {
    case .startToken: return "PATCH"
    case .updateToken: return "PUT"
    case .ended: return "DELETE"
    }
  }

  func path(device: String) -> String {
    let base = "\(LiveRelayClient.prefix)/devices/\(device)"
    switch self {
    case .startToken: return base
    case .updateToken(let activity, _), .ended(let activity): return "\(base)/activities/\(activity)"
    }
  }

  func body() throws -> Data {
    switch self {
    case .startToken(let token): return try JSONEncoder().encode(["liveActivityStartToken": token])
    case .updateToken(_, let token): return try JSONEncoder().encode(["token": token])
    case .ended: return Data()
    }
  }

  /// For a log line: what it is, never the token.
  public var name: String {
    switch self {
    case .startToken: return "start-token"
    case .updateToken: return "update-token"
    case .ended: return "ended"
    }
  }
}

public enum LiveRelayAnswer: Equatable {
  case sent
  /// A relay without this route (or that no longer knows the device): asking again changes nothing until the next launch.
  case unsupported(Int)
  /// Worth another try: no answer, a busy relay, or a challenge another request of the app used up.
  case retry(String)

  public var name: String {
    switch self {
    case .sent: return "sent"
    case .unsupported(let status): return "refused-\(status)"
    case .retry(let reason): return "retry-\(reason)"
    }
  }
}

/// The relay calls of a Live Activity, with the App Attest assertion the app's own calls use: a one-time challenge, then the
/// request signed over method, path, challenge and the exact body.
public struct LiveRelayClient {
  static let prefix = "/api/v1/relay"
  public typealias Assert = (_ keyId: String, _ clientDataHashBase64: String) async throws -> String

  private let http: HTTPSending
  private let assert: Assert

  public init(http: HTTPSending, assert: @escaping Assert) {
    self.http = http
    self.assert = assert
  }

  public func send(_ report: LiveReport, session: LiveRelaySession) async -> LiveRelayAnswer {
    let base = session.baseUrl.hasSuffix("/") ? String(session.baseUrl.dropLast()) : session.baseUrl
    let path = report.path(device: session.relayDeviceId)
    guard let challengeURL = URL(string: "\(base)\(Self.prefix)/challenge"), let url = URL(string: "\(base)\(path)"),
      url.scheme == "https", let body = try? report.body()
    else { return .unsupported(0) }

    var ask = URLRequest(url: challengeURL)
    ask.httpMethod = "POST"
    let challenge: String
    do {
      let issued = try await http.exchange(ask)
      guard issued.status / 100 == 2 else { return Self.answer(issued.status) }
      guard let raw = (try? JSONSerialization.jsonObject(with: issued.body)) as? [String: Any],
        let value = raw["challenge"] as? String, !value.isEmpty
      else { return .retry("challenge") }
      challenge = value
    } catch { return .retry(PushActionAccess.category(of: error)) }

    let bodyHash = SHA256.hash(data: body).map { String(format: "%02x", $0) }.joined()
    let canonical = ["v1", "assert", report.method, path, challenge, bodyHash].joined(separator: "|")
    let assertion: String
    do {
      assertion = try await assert(session.appAttestKeyId, Data(SHA256.hash(data: Data(canonical.utf8))).base64EncodedString())
    } catch AppAttestError.invalidKey {
      // The app registers again with a new key at its next launch.
      return .unsupported(0)
    } catch { return .retry("assertion") }

    var request = URLRequest(url: url)
    request.httpMethod = report.method
    request.setValue(challenge, forHTTPHeaderField: "x-relay-challenge")
    request.setValue(assertion, forHTTPHeaderField: "x-relay-assertion")
    if !body.isEmpty {
      request.setValue("application/json", forHTTPHeaderField: "content-type")
      request.httpBody = body
    }
    do { return Self.answer(try await http.exchange(request).status) } catch {
      return .retry(PushActionAccess.category(of: error))
    }
  }

  static func answer(_ status: Int) -> LiveRelayAnswer {
    switch status {
    case 200...299: return .sent
    // 401: the assertion counter or the challenge lost a race with a call of the app's own.
    case 401, 408, 429, 500...599: return .retry("http-\(status)")
    default: return .unsupported(status)
    }
  }
}

/// Sends a report until the relay took it, for as long as iOS lets the app run: a start push gives it seconds, not minutes.
public struct LiveReporter {
  public static let pauses: [TimeInterval] = [1, 3, 8]

  private let client: LiveRelayClient
  private let sleep: (TimeInterval) async throws -> Void

  public init(
    client: LiveRelayClient,
    sleep: @escaping (TimeInterval) async throws -> Void = { try await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) }
  ) {
    self.client = client
    self.sleep = sleep
  }

  /// `onTry` sees every answer, for the log.
  public func send(
    _ report: LiveReport, session: LiveRelaySession, onTry: (_ attempt: Int, _ answer: LiveRelayAnswer) -> Void = { _, _ in }
  ) async -> LiveRelayAnswer {
    var attempt = 1
    while true {
      let answer = await client.send(report, session: session)
      onTry(attempt, answer)
      guard case .retry = answer, attempt <= Self.pauses.count else { return answer }
      do { try await sleep(Self.pauses[attempt - 1]) } catch { return answer }
      attempt += 1
    }
  }
}

/// What the relay already holds, so a launch does not send the same token again. Digests only, in the app's own defaults.
public struct LiveSentLedger {
  static let key = "pushkit.live.sent"
  /// The relay may have lost a token the ledger still remembers: it is sent again after a day.
  static let trust: TimeInterval = 24 * 3600

  private let defaults: UserDefaults

  public init(defaults: UserDefaults = .standard) { self.defaults = defaults }

  private func entries() -> [String: Double] { defaults.dictionary(forKey: Self.key) as? [String: Double] ?? [:] }

  private func digest(_ report: LiveReport, _ session: LiveRelaySession) -> String? {
    let parts: [String]
    switch report {
    case .startToken(let token): parts = ["start", token]
    case .updateToken(let activity, let token): parts = ["update", activity, token]
    case .ended: return nil
    }
    let text = ([session.baseUrl, session.relayDeviceId] + parts).joined(separator: "|")
    return SHA256.hash(data: Data(text.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
  }

  public func holds(_ report: LiveReport, session: LiveRelaySession, now: Date = Date()) -> Bool {
    guard let digest = digest(report, session), let at = entries()[digest] else { return false }
    return now.timeIntervalSince1970 - at < Self.trust
  }

  public func remember(_ report: LiveReport, session: LiveRelaySession, now: Date = Date()) {
    guard let digest = digest(report, session) else { return }
    let live = entries().filter { now.timeIntervalSince1970 - $0.value < Self.trust }
    defaults.set(live.merging([digest: now.timeIntervalSince1970]) { $1 }, forKey: Self.key)
  }
}
