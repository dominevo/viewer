import XCTest

@testable import PushKitCore

private final class FakeHub: HTTPSending, @unchecked Sendable {
  let response: HTTPResponse
  private(set) var requests = 0
  init(_ response: HTTPResponse) { self.response = response }
  func send(_ request: URLRequest) async throws -> Int { try await exchange(request).status }
  func exchange(_ request: URLRequest) async throws -> HTTPResponse {
    requests += 1
    return response
  }
}

/// The hub extension credential in the app-group slot (planning#1285): how an extension reads it, how it reacts to
/// the hub's 401 reasons, and that no other reader mistakes it for an API token.
final class ExtensionCredentialTests: XCTestCase {
  private let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
    darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")
  private let imageId = "art_Zy-_0123456789abcdefgh"
  private let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00])
  private let now = Date(timeIntervalSince1970: 1_800_000_000)

  private func registration(_ store: InMemorySecretStore, expiresAt: Double? = 1_800_000_000_000 + 3_600_000)
    -> RegistrationStore
  {
    let registration = RegistrationStore(config: config, store: store, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
    try? registration.write(Registration(apiEndpoint: "https://hub.example", accessToken: "tok", expiresAt: expiresAt))
    return registration
  }

  private func images() -> BucketImageStore {
    BucketImageStore(
      directory: FileManager.default.temporaryDirectory.appendingPathComponent("ext-cred-\(UUID().uuidString)"))
  }

  private func body(_ reason: String) -> Data { Data(#"{"error":"nope","reason":"\#(reason)"}"#.utf8) }

  /// Runs one fetch against a hub answering `status`, with the refusal handler acting on the slot like the extension.
  private func fetch(_ store: InMemorySecretStore, status: Int, reason: String?) async -> (BucketImageFetch.Outcome, Int) {
    let registration = registration(store)
    let hub = FakeHub(HTTPResponse(status: status, body: reason.map(body) ?? png))
    let outcome = await BucketImageFetch.ensure(
      id: imageId, store: images(), credentials: ApiCredentials.stored(from: registration),
      onCredentialRefused: { refusal, token in
        switch refusal {
        case .revoked: try? registration.markCredentialRevoked(ifToken: token)
        case .drop: try? registration.clearCredential(ifToken: token)
        case .rotated: try? registration.markCredentialExpired(ifToken: token)
        }
      }, now: now, http: hub)
    return (outcome, hub.requests)
  }

  func testTheSlotRoundTripsTheExpiry() throws {
    let store = InMemorySecretStore()
    let slot = registration(store, expiresAt: 1_800_003_600_000)
    XCTAssertEqual(try slot.credentialExpiresAt(), Date(timeIntervalSince1970: 1_800_003_600))
    let stored = try XCTUnwrap(ApiCredentials.stored(from: slot))
    XCTAssertTrue(stored.isExtensionCredential)
  }

  func testAnExpiredCredentialMakesNoRequest() async {
    let store = InMemorySecretStore()
    let registration = registration(store, expiresAt: 1_800_000_000_000 - 1)
    let hub = FakeHub(HTTPResponse(status: 200, body: png))
    let outcome = await BucketImageFetch.ensure(
      id: imageId, store: images(), credentials: ApiCredentials.stored(from: registration), now: now, http: hub)
    XCTAssertEqual(outcome, .failed("credential-expired-local"))
    XCTAssertEqual(hub.requests, 0)
  }

  func testRevokedAndExpiredDropTheCredentialButNotTheKeys() async throws {
    for reason in ["revoked", "expired"] {
      let store = InMemorySecretStore()
      let keyed = RegistrationStore(config: config, store: store, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
      try store.write(Data("PEM".utf8), service: PushSlot.hub(key: "a").scoped(config.privateKeyService))
      let (outcome, _) = await fetch(store, status: 401, reason: reason)
      XCTAssertEqual(outcome, .failed("credential-\(reason)"))
      XCTAssertNil(try keyed.accessToken(), reason)
      XCTAssertNil(try keyed.apiEndpoint(), reason)
      XCTAssertNil(try keyed.credentialExpiresAt(), reason)
      XCTAssertEqual(try keyed.privateKeyPem(), "PEM", "the push key survives \(reason)")
    }
  }

  func testRotatedMarksTheSlotExpiredAndScopeLeavesItAlone() async throws {
    let rotated = InMemorySecretStore()
    let (rotatedOutcome, _) = await fetch(rotated, status: 401, reason: "rotated")
    XCTAssertEqual(rotatedOutcome, .failed("credential-rotated"))
    let slot = RegistrationStore(config: config, store: rotated, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
    XCTAssertEqual(try slot.accessToken(), "tok", "the token stays: it is still marked as an extension credential")
    XCTAssertLessThan(try XCTUnwrap(slot.credentialExpiresAt()), now)

    let scoped = InMemorySecretStore()
    let (scopeOutcome, _) = await fetch(scoped, status: 401, reason: "scope")
    XCTAssertEqual(scopeOutcome, .failed("credential-scope"))
    let untouched = RegistrationStore(config: config, store: scoped, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
    XCTAssertEqual(try untouched.accessToken(), "tok")
    XCTAssertEqual(try untouched.credentialExpiresAt(), Date(timeIntervalSince1970: 1_800_003_600))
  }

  func testRateLimitFailsAndLeavesTheSlot() async throws {
    let store = InMemorySecretStore()
    let (outcome, _) = await fetch(store, status: 429, reason: nil)
    XCTAssertEqual(outcome, .failed("rate-limited"))
    XCTAssertEqual(try RegistrationStore(config: config, store: store, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory).accessToken(), "tok")
  }

  func testARefusalNeverDeletesACredentialTheAppJustReplaced() async throws {
    let store = InMemorySecretStore()
    let registration = registration(store)
    let stale = try XCTUnwrap(ApiCredentials.stored(from: registration))
    try registration.write(Registration(apiEndpoint: "https://hub.example", accessToken: "fresh", expiresAt: 1_900_000_000_000))
    let hub = FakeHub(HTTPResponse(status: 401, body: body("revoked")))
    _ = await BucketImageFetch.ensure(
      id: imageId, store: images(), credentials: stale,
      onCredentialRefused: { _, token in try? registration.clearCredential(ifToken: token) }, now: now, http: hub)
    XCTAssertEqual(try registration.accessToken(), "fresh")
  }

  func testNoApiReaderSeesAnExtensionCredential() {
    let store = InMemorySecretStore()
    let extensionSlot = registration(store)
    XCTAssertNotNil(ApiCredentials.stored(from: extensionSlot))
    XCTAssertNil(ApiCredentials.storedForApiActions(from: extensionSlot), "the /api/v1 buttons must not use it")

    let legacyStore = InMemorySecretStore()
    let legacy = registration(legacyStore, expiresAt: nil)
    XCTAssertNotNil(ApiCredentials.storedForApiActions(from: legacy), "a pre-expiry token behaves as it always did")
  }

  func testClearRemovesTheExpiryWithTheSlot() throws {
    let store = InMemorySecretStore()
    let slot = registration(store)
    try slot.clear()
    XCTAssertNil(try slot.credentialExpiresAt())
  }

  func testRevokedLeavesAMarkerExpiredDoesNot() async throws {
    let revoked = InMemorySecretStore()
    _ = await fetch(revoked, status: 401, reason: "revoked")
    let revokedSlot = RegistrationStore(config: config, store: revoked, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
    XCTAssertTrue(try revokedSlot.isCredentialRevoked())
    XCTAssertNil(try revokedSlot.accessToken())
    XCTAssertNil(try revokedSlot.credentialExpiresAt())
    XCTAssertNil(ApiCredentials.stored(from: revokedSlot))

    let expired = InMemorySecretStore()
    _ = await fetch(expired, status: 401, reason: "expired")
    XCTAssertFalse(try RegistrationStore(config: config, store: expired, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory).isCredentialRevoked())
  }

  func testAFreshWriteOrAClearRemovesTheRevokedMarker() async throws {
    let store = InMemorySecretStore()
    _ = await fetch(store, status: 401, reason: "revoked")
    let slot = RegistrationStore(config: config, store: store, slot: .hub(key: "a"), cacheDirectory: TestCaches.directory)
    try slot.write(Registration(apiEndpoint: "https://hub.example", accessToken: "new", expiresAt: 1_900_000_000_000))
    XCTAssertFalse(try slot.isCredentialRevoked())
    _ = await fetch(store, status: 401, reason: "revoked")
    try slot.clear()
    XCTAssertFalse(try slot.isCredentialRevoked())
  }

  func testARevokeNeverMarksACredentialTheAppJustReplaced() throws {
    let store = InMemorySecretStore()
    let slot = registration(store)
    try slot.write(Registration(apiEndpoint: "https://hub.example", accessToken: "fresh", expiresAt: 1_900_000_000_000))
    try slot.markCredentialRevoked(ifToken: "tok")
    XCTAssertFalse(try slot.isCredentialRevoked())
    XCTAssertEqual(try slot.accessToken(), "fresh")
  }
}
