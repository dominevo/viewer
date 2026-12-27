import Foundation

/// What the JS side hands over after a device registered with the hub. The
/// private key is not part of it: the phone generates it (`PushKeyPair`) and
/// it never crosses the bridge.
public struct Registration: Equatable {
  public let apiEndpoint: String?
  public let accessToken: String?
  /// Epoch milliseconds. Present: the token is a hub extension credential with a life of its own.
  public let expiresAt: Double?

  public init(apiEndpoint: String? = nil, accessToken: String? = nil, expiresAt: Double? = nil) {
    self.apiEndpoint = apiEndpoint
    self.accessToken = accessToken
    self.expiresAt = expiresAt
  }
}

/// The app writes, the extensions read. An extension never writes a token:
/// a refresh there races the JS side that owns the session.
public struct RegistrationStore {
  private let config: PushKitConfig
  private let store: SecretStore
  private let slot: PushSlot
  /// Where the widgets keep this server's designs and saved grids; they go with the credential. nil: the App Group container.
  private let cacheDirectory: URL?

  /// `slot` defaults to the legacy one: the single registration of an earlier build.
  public init(config: PushKitConfig, store: SecretStore, slot: PushSlot = .legacy, cacheDirectory: URL? = nil) {
    self.config = config
    self.store = store
    self.slot = slot
    self.cacheDirectory = cacheDirectory
  }

  public init(config: PushKitConfig, slot: PushSlot = .legacy) {
    self.init(config: config, store: KeychainSecretStore(config: config), slot: slot)
  }

  /// The server's cached designs and saved grids die with its credential: they name its devices.
  private func purgeCaches() {
    guard let directory = cacheDirectory ?? SlotCaches.directory(appGroup: config.appGroup) else { return }
    SlotCaches.purge(slot: slot, directory: directory)
  }

  public func privateKeyPem() throws -> String? { try string(slot.scoped(config.privateKeyService)) }
  public func previousPrivateKeyPem() throws -> String? { try string(slot.scoped(config.privateKeyPrevService)) }
  public func accessToken() throws -> String? { try string(slot.scoped(config.authService)) }
  public func apiEndpoint() throws -> String? { try string(slot.scoped(config.apiEndpointService)) }

  /// When the slot's extension credential expires, or nil when the slot holds none (or a pre-expiry token).
  public func credentialExpiresAt() throws -> Date? {
    guard let text = try string(slot.scoped(config.credentialExpiryService)), let ms = Double(text) else { return nil }
    return Date(timeIntervalSince1970: ms / 1000)
  }

  /// Replaces the endpoint and the token: an absent optional removes its item,
  /// so a token from a previous account cannot outlive a new registration.
  /// Never touches the key items.
  public func write(_ registration: Registration) throws {
    try put(registration.apiEndpoint, service: slot.scoped(config.apiEndpointService))
    try put(registration.accessToken, service: slot.scoped(config.authService))
    try put(registration.expiresAt.map { String(Int64($0)) }, service: slot.scoped(config.credentialExpiryService))
    try PushKeyIndex(config: config, store: store).add(slot)
  }

  /// The hub refused the credential (expired): endpoint, token and expiry go, the keys stay. The slot's caches stay too: the app
  /// registers again under the same slot and the last good designs and grids serve meanwhile. A revoked pairing or a sign-out
  /// purges them (`markCredentialRevoked`, `clear`).
  /// `ifToken`: only while the slot still holds the token that was refused, so a credential the app has just
  /// written (it mints in the foreground while an extension runs) is never deleted by the answer to the old one.
  public func clearCredential(ifToken: String? = nil) throws {
    if let expected = ifToken, try accessToken() != expected { return }
    for service in [config.authService, config.apiEndpointService, config.credentialExpiryService] {
      try store.remove(service: slot.scoped(service))
    }
  }

  /// The hub says the device is gone (401 `revoked`): the credential goes and a marker stays, so the app re-registers
  /// WITHOUT asking for a new one. A fresh `write` or a `clear` removes the marker.
  public func markCredentialRevoked(ifToken: String? = nil) throws {
    if let expected = ifToken, try accessToken() != expected { return }
    try clearCredential()
    purgeCaches()
    try put(RegistrationStore.revokedMarker, service: slot.scoped(config.credentialExpiryService))
  }

  /// Another person signed in to this server: the credential of the one before goes with everything the widgets kept of his
  /// answers, the calendar included. The slot reads as empty, so the app registers again; the keys stay. The credential goes
  /// first: a read that loaded it before the purge is refused by the purge's stamp, and none can load it after.
  /// When the credential cannot be deleted, the answers go all the same and the error is thrown: the app tries again.
  public func forgetPerson() throws {
    let credential = Swift.Result { try clearCredential() }
    purgeCaches()
    purgeCalendar()
    try credential.get()
  }

  private func purgeCalendar() {
    guard let directory = cacheDirectory ?? SlotCaches.directory(appGroup: config.appGroup) else { return }
    let calendars = CalendarStore(directory: directory)
    let kept = calendars.load()
    // An unstamped file was read with the first usable credential, which may have been this one.
    if kept.slot == nil || kept.slot == slot.id, kept != kept.cleared() { calendars.save(kept.cleared()) }
  }

  public static let revokedMarker = "revoked"

  public func isCredentialRevoked() throws -> Bool {
    try string(slot.scoped(config.credentialExpiryService)) == RegistrationStore.revokedMarker
  }

  /// The hub rotated the credential: this copy is dead, but the slot stays marked as an extension credential (so no
  /// API reader picks the token up) and the app sees an expiry in the past and registers again.
  public func markCredentialExpired(ifToken: String? = nil) throws {
    if let expected = ifToken, try accessToken() != expected { return }
    try put("1", service: slot.scoped(config.credentialExpiryService))
  }

  /// Removes this slot's registration and keys only; another server's slot stays.
  public func clear() throws {
    for service in [
      config.privateKeyService, config.privateKeyNextService, config.privateKeyPrevService,
      config.authService, config.apiEndpointService, config.credentialExpiryService,
    ] {
      try store.remove(service: slot.scoped(service))
    }
    purgeCaches()
    try PushKeyIndex(config: config, store: store).drop(slot)
  }

  /// Sign-out of the whole device: every slot, the legacy one included.
  public static func clearAll(config: PushKitConfig, store: SecretStore, cacheDirectory: URL? = nil) throws {
    let index = PushKeyIndex(config: config, store: store)
    for slot in index.slots() {
      try RegistrationStore(config: config, store: store, slot: slot, cacheDirectory: cacheDirectory).clear()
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
