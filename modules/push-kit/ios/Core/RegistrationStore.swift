import Foundation

/// What the JS side hands over after a device registered with the hub. The
/// private key is not part of it: the phone generates it (`PushKeyPair`) and
/// it never crosses the bridge.
public struct Registration: Equatable {
  public let apiEndpoint: String?
  public let accessToken: String?

  public init(apiEndpoint: String? = nil, accessToken: String? = nil) {
    self.apiEndpoint = apiEndpoint
    self.accessToken = accessToken
  }
}

/// The app writes, the extensions read. An extension never writes a token:
/// a refresh there races the JS side that owns the session.
public struct RegistrationStore {
  private let config: PushKitConfig
  private let store: SecretStore
  private let slot: PushSlot

  /// `slot` defaults to the legacy one: the single registration of an earlier build.
  public init(config: PushKitConfig, store: SecretStore, slot: PushSlot = .legacy) {
    self.config = config
    self.store = store
    self.slot = slot
  }

  public init(config: PushKitConfig, slot: PushSlot = .legacy) {
    self.init(config: config, store: KeychainSecretStore(config: config), slot: slot)
  }

  public func privateKeyPem() throws -> String? { try string(slot.scoped(config.privateKeyService)) }
  public func previousPrivateKeyPem() throws -> String? { try string(slot.scoped(config.privateKeyPrevService)) }
  public func accessToken() throws -> String? { try string(slot.scoped(config.authService)) }
  public func apiEndpoint() throws -> String? { try string(slot.scoped(config.apiEndpointService)) }

  /// Replaces the endpoint and the token: an absent optional removes its item,
  /// so a token from a previous account cannot outlive a new registration.
  /// Never touches the key items.
  public func write(_ registration: Registration) throws {
    try put(registration.apiEndpoint, service: slot.scoped(config.apiEndpointService))
    try put(registration.accessToken, service: slot.scoped(config.authService))
    try PushKeyIndex(config: config, store: store).add(slot)
  }

  /// Removes this slot's registration and keys only; another server's slot stays.
  public func clear() throws {
    for service in [
      config.privateKeyService, config.privateKeyNextService, config.privateKeyPrevService,
      config.authService, config.apiEndpointService,
    ] {
      try store.remove(service: slot.scoped(service))
    }
    try PushKeyIndex(config: config, store: store).drop(slot)
  }

  /// Sign-out of the whole device: every slot, the legacy one included.
  public static func clearAll(config: PushKitConfig, store: SecretStore) throws {
    let index = PushKeyIndex(config: config, store: store)
    for slot in index.slots() { try RegistrationStore(config: config, store: store, slot: slot).clear() }
  }

  private func string(_ service: String) throws -> String? {
    guard let data = try store.read(service: service) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  private func put(_ value: String?, service: String) throws {
    guard let value = value, !value.isEmpty else { return try store.remove(service: service) }
    try store.write(Data(value.utf8), service: service)
  }
}
