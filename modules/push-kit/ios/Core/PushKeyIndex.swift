import Foundation

/// The shared-group index the extension reads: which slot holds the key a
/// push was sealed for (`f` is the fingerprint), and which slots exist so a
/// sign-out can clear all of them. Rebuilt from the key items on every
/// commit, write and clear, so it never outlives the keys it points at.
public struct PushKeyIndex {
  private struct Document: Codable {
    var slots: [String] = []
    var keys: [String: String] = [:]
  }

  private let config: PushKitConfig
  private let store: SecretStore

  public init(config: PushKitConfig, store: SecretStore) {
    self.config = config
    self.store = store
  }

  private var service: String { "\(config.servicePrefix)-key-index" }

  private func load() -> Document {
    guard let data = (try? store.read(service: service)) ?? nil,
      let document = try? JSONDecoder().decode(Document.self, from: data)
    else { return Document() }
    return document
  }

  /// The legacy slot first, then every slot that was registered.
  public func slots() -> [PushSlot] {
    [PushSlot.legacy] + load().slots.map { PushSlot(id: $0) }.filter { !$0.isLegacy }
  }

  /// The slot whose current or previous key has this fingerprint.
  public func slot(forFingerprint fingerprint: String) -> PushSlot? {
    load().keys[fingerprint].map { PushSlot(id: $0) }
  }

  /// Notes that a slot exists, then rebuilds the fingerprint map.
  public func add(_ slot: PushSlot) throws {
    var document = load()
    if !slot.isLegacy, !document.slots.contains(slot.id) { document.slots.append(slot.id) }
    try save(document)
  }

  /// Forgets a slot (its items were removed), then rebuilds the fingerprint map.
  public func drop(_ slot: PushSlot) throws {
    var document = load()
    document.slots.removeAll { $0 == slot.id }
    try save(document)
  }

  public func refresh() throws { try save(load()) }

  private func save(_ document: Document) throws {
    var next = document
    next.keys = [:]
    for slot in [PushSlot.legacy] + document.slots.map({ PushSlot(id: $0) }) {
      for service in [config.privateKeyService, config.privateKeyPrevService] {
        guard let data = try store.read(service: slot.scoped(service)),
          let pem = String(data: data, encoding: .utf8),
          let fingerprint = try? PushKeyPair.publicKey(fromPEM: pem).fingerprint
        else { continue }
        if next.keys[fingerprint] == nil { next.keys[fingerprint] = slot.id }
      }
    }
    // Nothing left to point at: no item either, so a sign-out leaves the keychain empty.
    if next.slots.isEmpty && next.keys.isEmpty { return try store.remove(service: service) }
    try store.write(try JSONEncoder().encode(next), service: service)
  }
}

/// One slot's private keys, current first.
public struct PushKeyCandidate: Equatable {
  public let slot: PushSlot
  public let pems: [String]
}

/// What the extension asks of the store: the keys to try for a push, and which
/// slot opened it (that slot, and no other, supplies the endpoint and token).
public struct PushKeyResolver {
  private let config: PushKitConfig
  private let store: SecretStore

  public init(config: PushKitConfig, store: SecretStore) {
    self.config = config
    self.store = store
  }

  public init(config: PushKitConfig) {
    self.init(config: config, store: KeychainSecretStore(config: config))
  }

  /// The slot the fingerprint names first, then the legacy slot, then every other slot. An absent or unknown fingerprint (a hub
  /// that predates it) starts with the legacy slot. Slots without a key are left out.
  public func candidates(fingerprint: String?) throws -> [PushKeyCandidate] {
    let index = PushKeyIndex(config: config, store: store)
    var order: [PushSlot] = []
    if let fingerprint = fingerprint, let named = index.slot(forFingerprint: fingerprint) { order.append(named) }
    for slot in index.slots() where !order.contains(slot) { order.append(slot) }
    return try order.compactMap { slot in
      let registration = RegistrationStore(config: config, store: store, slot: slot)
      let pems = [try registration.privateKeyPem(), try registration.previousPrivateKeyPem()].compactMap { $0 }
      return pems.isEmpty ? nil : PushKeyCandidate(slot: slot, pems: pems)
    }
  }

  /// Opens the envelope with the first slot whose key unwraps it, and says which slot that was.
  public static func decrypt(_ sealed: String, candidates: [PushKeyCandidate]) throws -> (data: Data, slot: PushSlot) {
    var last: Error = EnvelopeError.keyUnwrapFailed
    for candidate in candidates {
      let decryptor = FallbackEnvelopeDecryptor(privateKeyPEMs: candidate.pems)
      if decryptor.isEmpty { continue }
      do { return (try decryptor.decrypt(sealed), candidate.slot) } catch EnvelopeError.keyUnwrapFailed {
        last = EnvelopeError.keyUnwrapFailed
      }
    }
    throw last
  }
}
