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

/// The pass of each notification, and the fact that its grant was spent, in the shared keychain.
///
/// The grant is single-use and the hub never says "you already asked", so the only safe memory is ours: a
/// record `markedAt` is written BEFORE the POST goes out, whether or not a pass can be kept afterwards, and
/// it outlives the pass. A later extension process (collapse, expand again) with the record and no valid pass
/// does not POST: the chips grey and LIVE says it expired. An expired pass is never deleted-and-asked-again.
///
/// Accepted limit: the pass lives 10 minutes from the expand. A LIVE tap after that finds a spent grant and an
/// expired pass: the live tile reads "expired" and the app is the way on.
///
/// Pruning: records older than a day are dropped with their pass; a record whose pass item is gone loses its
/// expiry. The keychain items of this kit cannot be enumerated through `SecretStore`, so an item whose record
/// was lost (index write failed) is not found; it holds one expired token and is bounded by the index write
/// failing, which is rare.
public struct LivePassCache {
  private let store: SecretStore
  private let servicePrefix: String

  /// How long a record of a spent grant is kept: far past any notification still on screen.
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

  /// The grant of this notification was spent (a POST went out, or was about to).
  public func isConsumed(id: String) -> Bool { loadIndex()[id] != nil }

  /// Records the spend before the POST. False when the keychain refused: the caller still goes on (a hub that
  /// cannot be reached twice is the lesser harm), but only this process remembers.
  @discardableResult
  public func markConsumed(id: String, now: Date = Date()) -> Bool {
    var index = prune(loadIndex(), now: now)
    index[id] = Record(markedAt: now.timeIntervalSince1970, expiresAt: nil)
    return saveIndex(index)
  }

  /// The grant never reached the hub (no HTTP answer): it is unspent again.
  public func unmark(id: String) {
    var index = loadIndex()
    index[id] = nil
    _ = saveIndex(index)
  }

  /// The pass of this notification while it is valid. An expired one answers nil and STAYS: the record says
  /// the grant is spent, and nothing may ask the hub again.
  public func read(id: String, now: Date = Date()) -> LivePass? {
    guard let data = (try? store.read(service: service(id))) ?? nil,
      let pass = try? Self.decoder.decode(LivePass.self, from: data), pass.isValid(now: now)
    else { return nil }
    return pass
  }

  public func write(_ pass: LivePass, id: String, now: Date = Date()) {
    guard let data = try? Self.encoder.encode(pass), (try? store.write(data, service: service(id))) != nil else { return }
    var index = prune(loadIndex(), now: now)
    index[id] = Record(
      markedAt: index[id]?.markedAt ?? now.timeIntervalSince1970, expiresAt: pass.expiresAt.timeIntervalSince1970)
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

/// One POST per notification id, however many callers ask and however many extension processes live and die:
/// the expand asks first, the LIVE tap later. A later asker gets the cached pass, waits for the exchange in
/// flight, or learns the grant is spent. Only a request that never got an HTTP answer may be tried once more
/// (the LIVE tap); any answer from the hub, a refusal included, is final.
public final class LivePassBroker {
  private let cache: LivePassCache?
  private let transport: LiveGrant.Transport
  private let now: () -> Date
  private let lock = NSLock()
  private var started: Set<String> = []
  private var retried: Set<String> = []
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
    if started.contains(id) || cache?.isConsumed(id: id) == true {
      lock.unlock()
      return completion(LiveGrant.Outcome.consumed)
    }
    started.insert(id)
    waiting[id] = [completion]
    lock.unlock()
    // Before the request, so that a process killed mid-flight does not leave a grant that looks unspent.
    cache?.markConsumed(id: id, now: now())
    LiveGrant.exchange(grant, transport: transport, now: now()) { [self] outcome in
      if let pass = outcome.pass { cache?.write(pass, id: id, now: now()) }
      lock.lock()
      let callbacks = waiting.removeValue(forKey: id) ?? []
      if outcome.noHTTPAnswer, retried.insert(id).inserted {
        started.remove(id)
        cache?.unmark(id: id)
      }
      lock.unlock()
      for callback in callbacks { callback(outcome) }
    }
  }
}
