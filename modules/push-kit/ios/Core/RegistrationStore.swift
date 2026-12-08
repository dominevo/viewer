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

  public init(config: PushKitConfig, store: SecretStore) {
    self.config = config
    self.store = store
  }

  public init(config: PushKitConfig) {
    self.init(config: config, store: KeychainSecretStore(config: config))
  }

  public func privateKeyPem() throws -> String? { try string(config.privateKeyService) }
  public func previousPrivateKeyPem() throws -> String? { try string(config.privateKeyPrevService) }
  public func accessToken() throws -> String? { try string(config.authService) }
  public func apiEndpoint() throws -> String? { try string(config.apiEndpointService) }

  /// Replaces the endpoint and the token: an absent optional removes its item,
  /// so a token from a previous account cannot outlive a new registration.
  /// Never touches the key items.
  public func write(_ registration: Registration) throws {
    try put(registration.apiEndpoint, service: config.apiEndpointService)
    try put(registration.accessToken, service: config.authService)
  }

  public func clear() throws {
    for service in [
      config.privateKeyService, config.privateKeyNextService, config.privateKeyPrevService,
      config.authService, config.apiEndpointService,
    ] {
      try store.remove(service: service)
    }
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
