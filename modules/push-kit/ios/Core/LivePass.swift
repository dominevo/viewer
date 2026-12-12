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

/// The pass of each notification, in the shared keychain until it expires, so the second extension launch of
/// the same notification (collapse and expand again) does not need a second single-use exchange.
public struct LivePassCache {
  private let store: SecretStore
  private let servicePrefix: String

  public init(store: SecretStore, servicePrefix: String) {
    self.store = store
    self.servicePrefix = servicePrefix
  }

  public init(config: PushKitConfig) {
    self.init(store: KeychainSecretStore(config: config), servicePrefix: config.servicePrefix)
  }

  private func service(_ id: String) -> String { "\(servicePrefix).livePass.\(id)" }
  private var indexService: String { "\(servicePrefix).livePassIndex" }

  /// The pass of this notification while it is valid; an expired one is removed and answers nil.
  public func read(id: String, now: Date = Date()) -> LivePass? {
    guard let data = (try? store.read(service: service(id))) ?? nil,
      let pass = try? Self.decoder.decode(LivePass.self, from: data)
    else { return nil }
    if pass.isValid(now: now) { return pass }
    try? store.remove(service: service(id))
    return nil
  }

  /// Stores the pass and drops every other one that has expired, so the keychain does not collect them.
  public func write(_ pass: LivePass, id: String, now: Date = Date()) {
    var index = loadIndex()
    for (other, expires) in index where expires <= now.timeIntervalSince1970 && other != id {
      try? store.remove(service: service(other))
      index[other] = nil
    }
    guard let data = try? Self.encoder.encode(pass) else { return }
    do {
      try store.write(data, service: service(id))
      index[id] = pass.expiresAt.timeIntervalSince1970
      if let raw = try? JSONEncoder().encode(index) { try store.write(raw, service: indexService) }
    } catch {
      // Not cached: the next expand finds no pass and the chips fall back to "open in app".
    }
  }

  private func loadIndex() -> [String: TimeInterval] {
    guard let data = (try? store.read(service: indexService)) ?? nil,
      let index = try? JSONDecoder().decode([String: TimeInterval].self, from: data)
    else { return [:] }
    return index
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

/// One exchange per notification id, however many callers ask: the expand asks first, the LIVE tap later.
/// The grant is single-use, so a second POST would only burn it; a later asker gets the cached pass, waits
/// for the exchange in flight, or learns the grant is gone.
public final class LivePassBroker {
  private let cache: LivePassCache?
  private let transport: LiveGrant.Transport
  private let now: () -> Date
  private let lock = NSLock()
  private var started: Set<String> = []
  private var waiting: [String: [(LiveGrant.Outcome) -> Void]] = [:]

  public init(cache: LivePassCache?, transport: LiveGrant.Transport, now: @escaping () -> Date = Date.init) {
    self.cache = cache
    self.transport = transport
    self.now = now
  }

  public func pass(id: String, grant: URL, completion: @escaping (LiveGrant.Outcome) -> Void) {
    if let cached = cache?.read(id: id, now: now()) {
      return completion(LiveGrant.Outcome.cached(cached))
    }
    lock.lock()
    if waiting[id] != nil {
      waiting[id]?.append(completion)
      lock.unlock()
      return
    }
    guard started.insert(id).inserted else {
      lock.unlock()
      return completion(LiveGrant.Outcome.consumed)
    }
    waiting[id] = [completion]
    lock.unlock()
    LiveGrant.exchange(grant, transport: transport, now: now()) { [self] outcome in
      if let pass = outcome.pass { cache?.write(pass, id: id, now: now()) }
      lock.lock()
      let callbacks = waiting.removeValue(forKey: id) ?? []
      lock.unlock()
      for callback in callbacks { callback(outcome) }
    }
  }
}
