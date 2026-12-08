import Foundation

public enum AppAttestError: Error, Equatable {
  case unsupported
  /// `DCError.invalidKey`: seen after a reinstall or an OS reset. The cached key id is gone; the caller registers again.
  case invalidKey
  case invalidClientDataHash
  case failed(String)
}

/// What `DCAppAttestService` offers, behind a protocol so the session logic runs under `swift test`.
/// The real one lives in `Module/AppAttest.swift` (app target, DeviceCheck).
public protocol AppAttestBackend {
  var isSupported: Bool { get }
  func generateKey() async throws -> String
  func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data
  func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data
}

/// The App Attest key of this installation. The key id is cached in the app's OWN keychain group
/// (`KeychainSecretStore(accessGroup: nil)`), never the shared one: an extension has no use for it.
/// Every answer is public material (an attestation or an assertion, base64); nothing secret crosses the bridge.
public struct AppAttestSession {
  private let config: PushKitConfig
  private let store: SecretStore
  private let backend: AppAttestBackend

  public init(config: PushKitConfig, store: SecretStore, backend: AppAttestBackend) {
    self.config = config
    self.store = store
    self.backend = backend
  }

  public var isSupported: Bool { backend.isSupported }

  /// The cached key id, or a new key. `reset` always makes a new one: the relay accepts a key for ONE registration.
  public func keyId(reset: Bool) async throws -> String {
    guard backend.isSupported else { throw AppAttestError.unsupported }
    if !reset, let data = try store.read(service: config.appAttestKeyService),
      let cached = String(data: data, encoding: .utf8), !cached.isEmpty
    {
      return cached
    }
    let fresh = try await backend.generateKey()
    try store.write(Data(fresh.utf8), service: config.appAttestKeyService)
    return fresh
  }

  public func attest(keyId: String, clientDataHashBase64: String) async throws -> String {
    let hash = try Self.decodeHash(clientDataHashBase64)
    return try await guarded(keyId) { try await backend.attestKey(keyId, clientDataHash: hash) }
  }

  public func assert(keyId: String, clientDataHashBase64: String) async throws -> String {
    let hash = try Self.decodeHash(clientDataHashBase64)
    return try await guarded(keyId) { try await backend.generateAssertion(keyId, clientDataHash: hash) }
  }

  private func guarded(_ keyId: String, _ call: () async throws -> Data) async throws -> String {
    do {
      return try await call().base64EncodedString()
    } catch AppAttestError.invalidKey {
      if let data = try store.read(service: config.appAttestKeyService), String(data: data, encoding: .utf8) == keyId {
        try store.remove(service: config.appAttestKeyService)
      }
      throw AppAttestError.invalidKey
    }
  }

  private static func decodeHash(_ base64: String) throws -> Data {
    guard let data = Data(base64Encoded: base64), data.count == 32 else { throw AppAttestError.invalidClientDataHash }
    return data
  }
}
