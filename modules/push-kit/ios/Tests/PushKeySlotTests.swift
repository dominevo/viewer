import CryptoKit
import Security
import XCTest

@testable import PushKitCore

/// One key and one registration per server (planning#1118): the extension picks the key by the fingerprint the
/// payload names, and the endpoint and token of the slot whose key opened it.
final class PushKeySlotTests: XCTestCase {
  private let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
    darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")

  private let hubA = PushSlot.hub(key: "server-a")
  private let hubB = PushSlot.hub(key: "server-b")

  /// A key committed in a slot, as the app does after the hub acknowledged it. Returns its PEM-bound fingerprint.
  @discardableResult
  private func commit(_ store: InMemorySecretStore, _ slot: PushSlot, rotate: Bool = false) throws -> String {
    let pair = PushKeyPair(config: config, store: store, slot: slot)
    let key = try pair.ensure(rotate: rotate)
    try pair.commit(fingerprint: key.fingerprint)
    return key.fingerprint
  }

  private func pem(_ store: InMemorySecretStore, _ slot: PushSlot, previous: Bool = false) throws -> String {
    let registration = RegistrationStore(config: config, store: store, slot: slot, cacheDirectory: TestCaches.directory)
    return try XCTUnwrap(previous ? registration.previousPrivateKeyPem() : registration.privateKeyPem())
  }

  /// What the hub does: seals `plaintext` for the public half of a private key.
  private func seal(_ plaintext: String, for pem: String) throws -> String {
    let privateKey = try RSAPrivateKey.secKey(fromPEM: pem)
    let publicKey = try XCTUnwrap(SecKeyCopyPublicKey(privateKey))
    let aes = SymmetricKey(size: .bits256)
    let nonce = AES.GCM.Nonce()
    let box = try AES.GCM.seal(Data(plaintext.utf8), using: aes, nonce: nonce)
    let raw = aes.withUnsafeBytes { Data($0) }
    var error: Unmanaged<CFError>?
    let wrapped = try XCTUnwrap(
      SecKeyCreateEncryptedData(publicKey, .rsaEncryptionOAEPSHA256, raw as CFData, &error) as Data?)
    let wire: [String: String] = [
      "k": wrapped.base64EncodedString(), "i": Data(nonce).base64EncodedString(),
      "p": box.ciphertext.base64EncodedString(), "t": box.tag.base64EncodedString(),
    ]
    return try JSONSerialization.data(withJSONObject: wire).base64EncodedString()
  }

  private func open(_ store: InMemorySecretStore, _ sealed: String, f: String?) throws -> (String, PushSlot) {
    let candidates = try PushKeyResolver(config: config, store: store).candidates(fingerprint: f)
    let opened = try PushKeyResolver.decrypt(sealed, candidates: candidates)
    return (String(decoding: opened.data, as: UTF8.self), opened.slot)
  }

  func testASlotNameIsStableAndKeychainSafe() {
    XCTAssertEqual(PushSlot.hub(key: "https://hub.example/x?y=1"), PushSlot.hub(key: "https://hub.example/x?y=1"))
    XCTAssertNotEqual(hubA, hubB)
    XCTAssertEqual(hubA.id.count, 16)
    XCTAssertTrue(hubA.id.allSatisfy { $0.isHexDigit })
    XCTAssertEqual(PushSlot.legacy.scoped("pk-private-key"), "pk-private-key", "the legacy slot keeps the original name")
    XCTAssertNotEqual(hubA.scoped("pk-private-key"), PushSlot.legacy.scoped("pk-private-key"))
  }

  func testTwoServersKeepTheirOwnKeysAndTheOneARotationReplacedStillOpens() throws {
    let store = InMemorySecretStore()
    let oldA = try commit(store, hubA)
    let keyB = try commit(store, hubB)
    XCTAssertNotEqual(oldA, keyB)
    let sealedToOldA = try seal("to old A", for: try pem(store, hubA))
    // A rotation acknowledged by server A; server B has not changed and still seals to its key.
    let newA = try commit(store, hubA, rotate: true)
    XCTAssertNotEqual(newA, oldA)
    XCTAssertEqual(try PushKeyPair(config: config, store: store, slot: hubB).currentFingerprint(), keyB)

    let (textB, slotB) = try open(store, try seal("to B", for: try pem(store, hubB)), f: keyB)
    XCTAssertEqual(textB, "to B")
    XCTAssertEqual(slotB, hubB)
    let (textA, slotA) = try open(store, try seal("to new A", for: try pem(store, hubA)), f: newA)
    XCTAssertEqual(textA, "to new A")
    XCTAssertEqual(slotA, hubA)
    let (textOld, slotOld) = try open(store, sealedToOldA, f: oldA)
    XCTAssertEqual(textOld, "to old A", "a push sealed before server A switched opens through the previous key")
    XCTAssertEqual(slotOld, hubA)
  }

  func testTheIndexNamesTheSlotOfEveryCurrentAndPreviousKey() throws {
    let store = InMemorySecretStore()
    let oldA = try commit(store, hubA)
    let newA = try commit(store, hubA, rotate: true)
    let keyB = try commit(store, hubB)
    let index = PushKeyIndex(config: config, store: store)
    XCTAssertEqual(index.slot(forFingerprint: oldA), hubA)
    XCTAssertEqual(index.slot(forFingerprint: newA), hubA)
    XCTAssertEqual(index.slot(forFingerprint: keyB), hubB)
    XCTAssertNil(index.slot(forFingerprint: "unknown"))
  }

  func testTheEndpointAndTokenFollowTheSlotThatOpenedThePush() throws {
    let store = InMemorySecretStore()
    let keyA = try commit(store, hubA)
    let keyB = try commit(store, hubB)
    try RegistrationStore(config: config, store: store, slot: hubA, cacheDirectory: TestCaches.directory).write(
      Registration(apiEndpoint: "https://a.example", accessToken: "token-a"))
    try RegistrationStore(config: config, store: store, slot: hubB, cacheDirectory: TestCaches.directory).write(
      Registration(apiEndpoint: "https://b.example", accessToken: "token-b"))

    let (_, slotB) = try open(store, try seal("{}", for: try pem(store, hubB)), f: keyB)
    let registrationB = RegistrationStore(config: config, store: store, slot: slotB, cacheDirectory: TestCaches.directory)
    XCTAssertEqual(try registrationB.apiEndpoint(), "https://b.example")
    XCTAssertEqual(try registrationB.accessToken(), "token-b")
    let (_, slotA) = try open(store, try seal("{}", for: try pem(store, hubA)), f: keyA)
    XCTAssertEqual(try RegistrationStore(config: config, store: store, slot: slotA, cacheDirectory: TestCaches.directory).accessToken(), "token-a")

    // A wrong `f` cannot lend one server's token to another's push: the key that opens it decides.
    let (_, misnamed) = try open(store, try seal("{}", for: try pem(store, hubA)), f: keyB)
    XCTAssertEqual(misnamed, hubA)
  }

  func testAPushWithoutTheFingerprintFromTheLegacyKeyStillOpens() throws {
    let store = InMemorySecretStore()
    let legacyKey = try commit(store, .legacy)
    try commit(store, hubA)
    try RegistrationStore(config: config, store: store, cacheDirectory: TestCaches.directory).write(
      Registration(apiEndpoint: "https://old.example", accessToken: "token-old"))
    let sealed = try seal("from an old hub", for: try pem(store, .legacy))
    for f in [nil, "not-a-known-fingerprint"] as [String?] {
      let (text, slot) = try open(store, sealed, f: f)
      XCTAssertEqual(text, "from an old hub")
      XCTAssertEqual(slot, .legacy)
    }
    XCTAssertEqual(try PushKeyPair(config: config, store: store).currentFingerprint(), legacyKey)
    // The legacy items keep the names an earlier build wrote.
    XCTAssertNotNil(store.items[config.privateKeyService])
    XCTAssertEqual(try RegistrationStore(config: config, store: store, cacheDirectory: TestCaches.directory).accessToken(), "token-old")
  }

  func testAPushWithoutTheFingerprintFromAnotherSlotOpensThroughTheFallback() throws {
    let store = InMemorySecretStore()
    try commit(store, .legacy)
    try commit(store, hubA)
    let (text, slot) = try open(store, try seal("hub A, old relay", for: try pem(store, hubA)), f: nil)
    XCTAssertEqual(text, "hub A, old relay")
    XCTAssertEqual(slot, hubA)
  }

  func testClearingOneServerLeavesTheOthers() throws {
    let store = InMemorySecretStore()
    let keyA = try commit(store, hubA)
    let keyB = try commit(store, hubB)
    let legacy = try commit(store, .legacy)
    try RegistrationStore(config: config, store: store, slot: hubB, cacheDirectory: TestCaches.directory).write(
      Registration(apiEndpoint: "https://b.example", accessToken: "token-b"))
    let sealedToA = try seal("to A", for: try pem(store, hubA))

    try RegistrationStore(config: config, store: store, slot: hubA, cacheDirectory: TestCaches.directory).clear()

    XCTAssertThrowsError(try open(store, sealedToA, f: keyA)) { XCTAssertEqual($0 as? EnvelopeError, .keyUnwrapFailed) }
    XCTAssertEqual(try open(store, try seal("to B", for: try pem(store, hubB)), f: keyB).1, hubB)
    XCTAssertEqual(try RegistrationStore(config: config, store: store, slot: hubB, cacheDirectory: TestCaches.directory).accessToken(), "token-b")
    XCTAssertEqual(try PushKeyPair(config: config, store: store).currentFingerprint(), legacy)
    let index = PushKeyIndex(config: config, store: store)
    XCTAssertNil(index.slot(forFingerprint: keyA))
    XCTAssertEqual(index.slot(forFingerprint: keyB), hubB)
  }

  func testSignOutOfTheDeviceClearsEverySlotIncludingTheLegacyOne() throws {
    let store = InMemorySecretStore()
    try commit(store, hubA)
    try commit(store, .legacy)
    try RegistrationStore(config: config, store: store, slot: hubA, cacheDirectory: TestCaches.directory).write(Registration(apiEndpoint: "https://a", accessToken: "t"))
    try RegistrationStore.clearAll(config: config, store: store, cacheDirectory: TestCaches.directory)
    XCTAssertTrue(try PushKeyResolver(config: config, store: store).candidates(fingerprint: nil).isEmpty)
    XCTAssertTrue(store.items.isEmpty)
  }

  func testAStagedKeyOfOneServerIsNotAnotherServersCurrentKey() throws {
    let store = InMemorySecretStore()
    try commit(store, hubA)
    _ = try PushKeyPair(config: config, store: store, slot: hubB).ensure()
    XCTAssertNil(try PushKeyPair(config: config, store: store, slot: hubB).currentFingerprint())
    XCTAssertNotNil(try PushKeyPair(config: config, store: store, slot: hubA).currentFingerprint())
    try RegistrationStore.clearAll(config: config, store: store, cacheDirectory: TestCaches.directory)
    XCTAssertTrue(store.items.isEmpty, "a staged-only slot is found and cleared")
  }
}
