import XCTest

@testable import PushKitCore

private final class FakeBackend: AppAttestBackend {
  var isSupported = true
  var generated: [String] = []
  var attested: [(String, Data)] = []
  var asserted: [(String, Data)] = []
  var failure: AppAttestError?
  private var counter = 0

  func generateKey() async throws -> String {
    counter += 1
    let id = "key-\(counter)"
    generated.append(id)
    return id
  }

  func attestKey(_ keyId: String, clientDataHash: Data) async throws -> Data {
    if let failure = failure { throw failure }
    attested.append((keyId, clientDataHash))
    return Data("attestation-\(keyId)".utf8)
  }

  func generateAssertion(_ keyId: String, clientDataHash: Data) async throws -> Data {
    if let failure = failure { throw failure }
    asserted.append((keyId, clientDataHash))
    return Data("assertion-\(keyId)".utf8)
  }
}

final class AppAttestSessionTests: XCTestCase {
  private let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
    darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")
  private let digest = Data(repeating: 7, count: 32)

  private func make() -> (AppAttestSession, FakeBackend, InMemorySecretStore) {
    let backend = FakeBackend()
    let store = InMemorySecretStore()
    return (AppAttestSession(config: config, store: store, backend: backend), backend, store)
  }

  func testKeyIsGeneratedOnceAndCachedUnderTheAppOnlyService() async throws {
    let (session, backend, store) = make()
    let first = try await session.keyId(reset: false)
    let second = try await session.keyId(reset: false)
    XCTAssertEqual(first, second)
    XCTAssertEqual(backend.generated, ["key-1"])
    XCTAssertEqual(String(data: try XCTUnwrap(store.items[config.appAttestKeyService]), encoding: .utf8), "key-1")
    // never one of the shared-group key items
    XCTAssertEqual(store.items.keys.sorted(), [config.appAttestKeyService])
  }

  func testResetMakesANewKey() async throws {
    let (session, backend, _) = make()
    _ = try await session.keyId(reset: false)
    let fresh = try await session.keyId(reset: true)
    XCTAssertEqual(fresh, "key-2")
    XCTAssertEqual(backend.generated.count, 2)
    let cached = try await session.keyId(reset: false)
    XCTAssertEqual(cached, "key-2")
  }

  func testAttestAndAssertPassTheHashAndAnswerBase64() async throws {
    let (session, backend, _) = make()
    let id = try await session.keyId(reset: false)
    let attestation = try await session.attest(keyId: id, clientDataHashBase64: digest.base64EncodedString())
    let assertion = try await session.assert(keyId: id, clientDataHashBase64: digest.base64EncodedString())
    XCTAssertEqual(attestation, Data("attestation-key-1".utf8).base64EncodedString())
    XCTAssertEqual(assertion, Data("assertion-key-1".utf8).base64EncodedString())
    XCTAssertEqual(backend.attested.first?.1, digest)
    XCTAssertEqual(backend.asserted.first?.1, digest)
  }

  func testAHashThatIsNotThirtyTwoBytesIsRefusedBeforeTheBackend() async throws {
    let (session, backend, _) = make()
    do {
      _ = try await session.attest(keyId: "k", clientDataHashBase64: Data(repeating: 1, count: 31).base64EncodedString())
      XCTFail("expected a refusal")
    } catch { XCTAssertEqual(error as? AppAttestError, .invalidClientDataHash) }
    do {
      _ = try await session.assert(keyId: "k", clientDataHashBase64: "not base64!")
      XCTFail("expected a refusal")
    } catch { XCTAssertEqual(error as? AppAttestError, .invalidClientDataHash) }
    XCTAssertTrue(backend.attested.isEmpty)
  }

  func testAnInvalidKeyForgetsTheCachedKeyAndSurfaces() async throws {
    let (session, backend, store) = make()
    let id = try await session.keyId(reset: false)
    backend.failure = .invalidKey
    do {
      _ = try await session.assert(keyId: id, clientDataHashBase64: digest.base64EncodedString())
      XCTFail("expected invalidKey")
    } catch { XCTAssertEqual(error as? AppAttestError, .invalidKey) }
    XCTAssertNil(store.items[config.appAttestKeyService])
    backend.failure = nil
    let next = try await session.keyId(reset: false)
    XCTAssertEqual(next, "key-2")
  }

  func testAnInvalidKeyThatIsNotTheCachedOneLeavesTheCacheAlone() async throws {
    let (session, backend, store) = make()
    _ = try await session.keyId(reset: false)
    backend.failure = .invalidKey
    _ = try? await session.assert(keyId: "some-old-key", clientDataHashBase64: digest.base64EncodedString())
    XCTAssertNotNil(store.items[config.appAttestKeyService])
  }

  func testUnsupportedDeviceRefusesToMakeAKey() async throws {
    let (session, backend, _) = make()
    backend.isSupported = false
    XCTAssertFalse(session.isSupported)
    do {
      _ = try await session.keyId(reset: false)
      XCTFail("expected unsupported")
    } catch { XCTAssertEqual(error as? AppAttestError, .unsupported) }
    XCTAssertTrue(backend.generated.isEmpty)
  }
}
