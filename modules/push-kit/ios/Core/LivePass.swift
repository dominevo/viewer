import Foundation

/// What the live-grant exchange hands back: one share-view token, scoped to the notification's camera, that
/// serves both the live page and the control chips. It is a credential: never logged, never in UserDefaults.
public struct LivePass: Codable, Equatable {
  public let shareToken: String
  public let embedURL: String
  public let expiresAt: Date
  /// https origin (and path prefix, if any) of the hub; the control calls go under it.
  public let hubBase: URL
  /// The camera the token is scoped to.
  public let deviceID: Int

  /// A token this close to its end is treated as gone: the call would race the expiry.
  public static let margin: TimeInterval = 5

  public func isValid(now: Date) -> Bool { now.addingTimeInterval(LivePass.margin) < expiresAt }
}

/// The pass of each notification, in the shared keychain, so a second look at the same notification (collapse,
/// expand again) does not ask the hub again while the pass is valid. The hub mints a grant per POST and answers a
/// repeat within its window, so nothing here is single-use: an expired or missing pass is simply asked for again.
///
/// Pruning: records older than a day are dropped with their pass. The keychain items of this kit cannot be
/// enumerated through `SecretStore`, so an item whose record was lost (index write failed) is not found; it holds
/// one expired token and is bounded by the index write failing, which is rare.
public struct LivePassCache {
  private let store: SecretStore
  private let servicePrefix: String

  /// How long a record is kept: far past any notification still on screen.
  static let recordLifetime: TimeInterval = 86_400

  public init(store: SecretStore, servicePrefix: String) {
    self.store = store
    self.servicePrefix = servicePrefix
  }

  public init(config: PushKitConfig) {
    self.init(store: KeychainSecretStore(config: config), servicePrefix: config.servicePrefix)
  }

  private struct Record: Codable {
    var markedAt: TimeInterval
    var expiresAt: TimeInterval?
  }

  private func service(_ id: String) -> String { "\(servicePrefix).livePass.\(id)" }
  private var indexService: String { "\(servicePrefix).livePassIndex" }

  /// Whether a record of this notification is kept (a pass was written for it and not pruned yet).
  public func hasRecord(id: String) -> Bool { loadIndex()[id] != nil }

  /// The pass of this notification while it is valid; an expired one answers nil.
  public func read(id: String, now: Date = Date()) -> LivePass? {
    guard let data = (try? store.read(service: service(id))) ?? nil,
      let pass = try? Self.decoder.decode(LivePass.self, from: data), pass.isValid(now: now)
    else { return nil }
    return pass
  }

  public func write(_ pass: LivePass, id: String, now: Date = Date()) {
    guard let data = try? Self.encoder.encode(pass), (try? store.write(data, service: service(id))) != nil else { return }
    var index = prune(loadIndex(), now: now)
    index[id] = Record(markedAt: now.timeIntervalSince1970, expiresAt: pass.expiresAt.timeIntervalSince1970)
    _ = saveIndex(index)
  }

  private func prune(_ index: [String: Record], now: Date) -> [String: Record] {
    var kept = index
    for (id, record) in index {
      if record.markedAt + Self.recordLifetime <= now.timeIntervalSince1970 {
        try? store.remove(service: service(id))
        kept[id] = nil
      } else if record.expiresAt != nil, ((try? store.read(service: service(id))) ?? nil) == nil {
        kept[id]?.expiresAt = nil
      }
    }
    return kept
  }

  private func loadIndex() -> [String: Record] {
    guard let data = (try? store.read(service: indexService)) ?? nil,
      let index = try? JSONDecoder().decode([String: Record].self, from: data)
    else { return [:] }
    return index
  }

  private func saveIndex(_ index: [String: Record]) -> Bool {
    guard let raw = try? JSONEncoder().encode(index) else { return false }
    return (try? store.write(raw, service: indexService)) != nil
  }

  private static let encoder: JSONEncoder = {
    let encoder = JSONEncoder()
    encoder.dateEncodingStrategy = .secondsSince1970
    return encoder
  }()
  private static let decoder: JSONDecoder = {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .secondsSince1970
    return decoder
  }()
}

/// One POST per notification id at a time, however many callers ask: the expand asks first, the LIVE tap later. A
/// later asker gets the cached pass while it is valid, or waits for the request in flight; once the pass has
/// expired it is asked for again (the hub allows a repeat within the grant's window). An answer that says the
/// delivery is gone is final for this process: asking again would only draw the same 404, so it is never retried.
public final class LivePassBroker {
  private let cache: LivePassCache?
  private let transport: LiveGrant.Transport
  private let now: () -> Date
  private let lock = NSLock()
  private var waiting: [String: [(LiveGrant.Outcome) -> Void]] = [:]
  private var gone: [String: LiveGrant.Outcome] = [:]

  public init(cache: LivePassCache?, transport: LiveGrant.Transport, now: @escaping () -> Date = Date.init) {
    self.cache = cache
    self.transport = transport
    self.now = now
  }

  /// Which reference the pass is exchanged for. The two kinds never share a cache record or a request in flight.
  public enum Kind: Equatable {
    case live, controls

    fileprivate var label: String { self == .live ? "live grant" : "controls grant" }
    fileprivate func key(_ id: String) -> String { self == .live ? id : "controls.\(id)" }
    fileprivate func request(path: String, credentials: ApiCredentials) -> URLRequest? {
      self == .live
        ? LiveGrant.request(path: path, credentials: credentials)
        : ControlsGrant.request(path: path, credentials: credentials)
    }
  }

  /// The live pass of a notification (the live page and, on a hub without the controls reference, the chips).
  public func pass(
    id: String, path: String, credentials: ApiCredentials?, onCredentialRefused: CredentialRefusedHandler? = nil,
    completion: @escaping (LiveGrant.Outcome) -> Void
  ) {
    pass(kind: .live, id: id, path: path, credentials: credentials, onCredentialRefused: onCredentialRefused, completion: completion)
  }

  /// The controls pass of a notification. `renew` skips a still-valid cached pass: the hub refused it (401) although
  /// its own clock said it was good, so the reference is exchanged again.
  public func controlsPass(
    id: String, path: String, credentials: ApiCredentials?, renew: Bool = false,
    onCredentialRefused: CredentialRefusedHandler? = nil, completion: @escaping (LiveGrant.Outcome) -> Void
  ) {
    pass(
      kind: .controls, id: id, path: path, credentials: credentials, renew: renew,
      onCredentialRefused: onCredentialRefused, completion: completion)
  }

  private func pass(
    kind: Kind, id: String, path: String, credentials: ApiCredentials?, renew: Bool = false,
    onCredentialRefused: CredentialRefusedHandler?, completion: @escaping (LiveGrant.Outcome) -> Void
  ) {
    let key = kind.key(id)
    if !renew, let cached = cache?.read(id: key, now: now()) {
      return completion(
        kind == .live
          ? LiveGrant.Outcome.cached(cached)
          : LiveGrant.Outcome(liveURL: nil, failure: nil, logLine: "controls pass from cache", pass: cached, fromCache: true))
    }
    lock.lock()
    if let final = gone[key] {
      lock.unlock()
      return completion(final)
    }
    if waiting[key] != nil {
      waiting[key]?.append(completion)
      lock.unlock()
      return
    }
    guard let credentials = credentials else {
      lock.unlock()
      return completion(LiveGrant.Outcome(liveURL: nil, failure: .unavailable, logLine: "\(kind.label) not requested: no-credentials"))
    }
    guard let request = kind.request(path: path, credentials: credentials) else {
      lock.unlock()
      return completion(LiveGrant.Outcome(liveURL: nil, failure: .unavailable, logLine: "\(kind.label) not requested: \(HubRoute.unavailableReason(path: path, credentials: credentials))"))
    }
    waiting[key] = [completion]
    lock.unlock()
    let done: (LiveGrant.Outcome) -> Void = { [self] outcome in
      if let pass = outcome.pass { cache?.write(pass, id: key, now: now()) }
      outcome.refusal?.reportRefusal(token: credentials.token, to: onCredentialRefused)
      lock.lock()
      let callbacks = waiting.removeValue(forKey: key) ?? []
      if outcome.failure == .gone { gone[key] = outcome }
      lock.unlock()
      for callback in callbacks { callback(outcome) }
    }
    switch kind {
    case .live: LiveGrant.exchange(request, transport: transport, now: now(), completion: done)
    case .controls:
      ControlsGrant.exchange(request, endpoint: credentials.endpoint, transport: transport, now: now(), completion: done)
    }
  }
}
