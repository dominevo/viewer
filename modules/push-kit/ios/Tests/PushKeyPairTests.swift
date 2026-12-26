import CryptoKit
import XCTest

@testable import PushKitCore

final class PushKeyPairTests: XCTestCase {
  private let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
    darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")

  private func make() -> (PushKeyPair, InMemorySecretStore) {
    let store = InMemorySecretStore()
    return (PushKeyPair(config: config, store: store), store)
  }

  private func pem(_ store: InMemorySecretStore, _ service: String) -> String? {
    store.items[service].flatMap { String(data: $0, encoding: .utf8) }
  }

  private func jwkFields(_ jwk: String) throws -> [String: Any] {
    try JSONSerialization.jsonObject(with: Data(jwk.utf8)) as! [String: Any]
  }

  private func sealedForCurrent(_ keyFile: String, _ vector: String) throws -> (String, String) {
    (try Fixtures.vector(vector).userInfo["e"] as! String, try Fixtures.privateKey(keyFile))
  }

  // MARK: generation

  func testGeneratedKeyIs2048BitPKCS1PEMThatTheDecryptorAccepts() throws {
    let generated = try PushKeyPair.generate()
    XCTAssertTrue(generated.pem.hasPrefix("-----BEGIN RSA PRIVATE KEY-----\n"))
    XCTAssertTrue(generated.pem.hasSuffix("-----END RSA PRIVATE KEY-----\n"))
    let der = try RSAPrivateKey.pkcs1DER(fromPEM: generated.pem)
    var outer = DER.Reader(der)
    var body = DER.Reader(try outer.read(tag: DER.sequence))
    _ = try body.read(tag: DER.integer)
    var modulus = [UInt8](try body.read(tag: DER.integer))
    while modulus.first == 0 { modulus.removeFirst() }
    XCTAssertEqual(modulus.count, 256)
    XCTAssertNoThrow(try EnvelopeDecryptor(privateKeyPEM: generated.pem))
  }

  func testJWKCarriesTheFieldsTheHubImports() throws {
    let key = try PushKeyPair.generate().publicKey
    let jwk = try jwkFields(key.jwk)
    XCTAssertEqual(Set(jwk.keys), ["kty", "n", "e", "alg", "ext"])
    XCTAssertEqual(jwk["kty"] as? String, "RSA")
    XCTAssertEqual(jwk["alg"] as? String, "RSA-OAEP-256")
    XCTAssertEqual(jwk["ext"] as? Bool, true)
    let urlSafe = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
    for field in ["n", "e"] {
      let value = jwk[field] as! String
      XCTAssertTrue(value.unicodeScalars.allSatisfy(urlSafe.contains), "\(field) is base64url without padding")
    }
    XCTAssertEqual(jwk["e"] as? String, "AQAB")
    XCTAssertEqual(Data(base64URL: jwk["n"] as! String)?.count, 256)
    XCTAssertEqual(key.fingerprint.count, 43)
  }

  func testFingerprintIsSHA256OfNThenEAndDiffersPerKey() throws {
    let a = try PushKeyPair.generate().publicKey
    let b = try PushKeyPair.generate().publicKey
    XCTAssertNotEqual(a.fingerprint, b.fingerprint)
    let jwk = try jwkFields(a.jwk)
    let n = Data(base64URL: jwk["n"] as! String)!
    let e = Data(base64URL: jwk["e"] as! String)!
    XCTAssertEqual(a.fingerprint, Data(sha256: n + e).base64URLString)
  }

  // MARK: cross-language contract (hub encryptor <-> phone-style key)

  func testPhoneStyleFixtureYieldsTheJWKAndFingerprintTheHubScriptRecorded() throws {
    for file in ["TEST-ONLY-keypair-phone.json", "TEST-ONLY-keypair-phone-prev.json"] {
      let fixture = try Fixtures.json(file)
      let derived = try PushKeyPair.publicKey(fromPEM: fixture["privateKey"] as! String)
      XCTAssertEqual(derived.fingerprint, fixture["keyFingerprint"] as? String, file)
      XCTAssertEqual(derived.jwk, fixture["publicKeyJwk"] as? String, file)
    }
  }

  func testWhatTheHubSealedWithTheJWKOpensWithThePhoneStyleKey() throws {
    for name in ["hub-sealed", "hub-sealed-unicode"] {
      let vector = try Fixtures.vector("phone-\(name)")
      let opened = try Fixtures.decryptor(vector.keyFile).decryptJSONObject(vector.userInfo["e"] as! String)
      jsonEqual(opened, vector.plaintext as Any)
    }
    let unicode = try Fixtures.vector("phone-hub-sealed-unicode")
    let opened = try Fixtures.decryptor(unicode.keyFile).decryptJSONObject(unicode.userInfo["e"] as! String)
    XCTAssertEqual(opened["tit"] as? String, "Cancello — città")
  }

  func testHubSealedVectorParsesThroughPushPayload() throws {
    let vector = try Fixtures.vector("phone-hub-sealed")
    let decryptor = try Fixtures.decryptor(vector.keyFile)
    let payload = try PushPayload.parse(userInfo: vector.userInfo) { try decryptor.decrypt($0) }
    XCTAssertEqual(payload.title, "Front door")
    XCTAssertEqual(payload.body, "Person detected")
    XCTAssertEqual(payload.subtitle, "Camera 1")
  }

  func testSealedForAnotherPhoneKeyIsRejected() throws {
    let vector = try Fixtures.vector("phone-hub-sealed")
    let other = try Fixtures.decryptor("TEST-ONLY-keypair-phone-prev.json")
    XCTAssertThrowsError(try other.decrypt(vector.userInfo["e"] as! String)) {
      XCTAssertEqual($0 as? EnvelopeError, .keyUnwrapFailed)
    }
  }

  // MARK: slots

  func testFirstEnsureStagesToNextOnlyAndIsRepeatable() throws {
    let (pair, store) = make()
    let key = try pair.ensure()
    XCTAssertNotNil(pem(store, config.privateKeyNextService))
    XCTAssertNil(pem(store, config.privateKeyService))
    XCTAssertNil(try pair.currentFingerprint())
    XCTAssertEqual(try pair.stagedFingerprint(), key.fingerprint)
    XCTAssertEqual(try pair.ensure().fingerprint, key.fingerprint, "a staged key is returned again, not replaced")
  }

  func testCommitMakesTheStagedKeyCurrentAndClearsNext() throws {
    let (pair, store) = make()
    let key = try pair.ensure()
    try pair.commit(fingerprint: key.fingerprint)
    XCTAssertEqual(try pair.currentFingerprint(), key.fingerprint)
    XCTAssertNil(pem(store, config.privateKeyNextService))
    XCTAssertNil(pem(store, config.privateKeyPrevService), "a first key has nothing to demote")
    XCTAssertEqual(try pair.ensure().fingerprint, key.fingerprint, "no rotate: the current key is returned")
  }

  func testRotateStagesWithoutTouchingTheCurrentKey() throws {
    let (pair, store) = make()
    let first = try pair.ensure()
    try pair.commit(fingerprint: first.fingerprint)
    let currentPem = pem(store, config.privateKeyService)
    let next = try pair.ensure(rotate: true)
    XCTAssertNotEqual(next.fingerprint, first.fingerprint)
    XCTAssertEqual(pem(store, config.privateKeyService), currentPem, "the live key is untouched until the hub acknowledged")
    XCTAssertEqual(try pair.currentFingerprint(), first.fingerprint)
    XCTAssertNil(pem(store, config.privateKeyPrevService))
  }

  func testCommitDemotesTheOldKeyToPrev() throws {
    let (pair, store) = make()
    let first = try pair.ensure()
    try pair.commit(fingerprint: first.fingerprint)
    let firstPem = pem(store, config.privateKeyService)
    let second = try pair.ensure(rotate: true)
    try pair.commit(fingerprint: second.fingerprint)
    XCTAssertEqual(try pair.currentFingerprint(), second.fingerprint)
    XCTAssertEqual(pem(store, config.privateKeyPrevService), firstPem)
    XCTAssertNil(pem(store, config.privateKeyNextService))
    try pair.dropPrevious()
    XCTAssertNil(pem(store, config.privateKeyPrevService))
  }

  func testCommitRefusesAWrongFingerprintOrNothingStaged() throws {
    let (pair, store) = make()
    XCTAssertThrowsError(try pair.commit(fingerprint: "x")) { XCTAssertEqual($0 as? PushKeyPairError, .noStagedKey) }
    let key = try pair.ensure()
    XCTAssertThrowsError(try pair.commit(fingerprint: "not-" + key.fingerprint)) {
      XCTAssertEqual($0 as? PushKeyPairError, .fingerprintMismatch)
    }
    XCTAssertNil(pem(store, config.privateKeyService), "a refused commit changes nothing")
    XCTAssertNotNil(pem(store, config.privateKeyNextService))
  }

  func testClearRemovesEverySlot() throws {
    let (pair, store) = make()
    let first = try pair.ensure()
    try pair.commit(fingerprint: first.fingerprint)
    try pair.commit(fingerprint: try pair.ensure(rotate: true).fingerprint)
    _ = try pair.ensure(rotate: true)
    try pair.clear()
    XCTAssertTrue(store.items.isEmpty)
  }

  func testRegistrationClearAlsoRemovesTheStagedAndPreviousKeys() throws {
    let store = InMemorySecretStore()
    let pair = PushKeyPair(config: config, store: store)
    let first = try pair.ensure()
    try pair.commit(fingerprint: first.fingerprint)
    try pair.commit(fingerprint: try pair.ensure(rotate: true).fingerprint)
    _ = try pair.ensure(rotate: true)
    try RegistrationStore(config: config, store: store, cacheDirectory: TestCaches.directory).clear()
    XCTAssertTrue(store.items.isEmpty)
  }

  func testRegistrationWriteLeavesKeyItemsAlone() throws {
    let store = InMemorySecretStore()
    let pair = PushKeyPair(config: config, store: store)
    let key = try pair.ensure()
    try pair.commit(fingerprint: key.fingerprint)
    let registrations = RegistrationStore(config: config, store: store, cacheDirectory: TestCaches.directory)
    try registrations.write(Registration(apiEndpoint: nil, accessToken: nil))
    XCTAssertEqual(try registrations.previousPrivateKeyPem(), nil)
    XCTAssertNotNil(store.items[config.privateKeyService])
  }
}

// MARK: previous-key fallback (the extension's decryptor)

final class FallbackEnvelopeDecryptorTests: XCTestCase {
  private func phonePEM(_ file: String) throws -> String { try Fixtures.privateKey(file) }
  private func sealed(_ vector: String) throws -> String { try Fixtures.vector(vector).userInfo["e"] as! String }

  func testCurrentKeyOpensWithoutNeedingThePreviousOne() throws {
    let decryptor = FallbackEnvelopeDecryptor(privateKeyPEMs: [try phonePEM("TEST-ONLY-keypair-phone.json")])
    XCTAssertNoThrow(try decryptor.decrypt(try sealed("phone-hub-sealed")))
  }

  func testAPushSealedForThePreviousKeyOpensThroughTheFallback() throws {
    let current = try phonePEM("TEST-ONLY-keypair-phone.json")
    let previous = try phonePEM("TEST-ONLY-keypair-phone-prev.json")
    let blob = try sealed("phone-hub-sealed-for-previous-key")
    XCTAssertThrowsError(try FallbackEnvelopeDecryptor(privateKeyPEMs: [current]).decrypt(blob)) {
      XCTAssertEqual($0 as? EnvelopeError, .keyUnwrapFailed)
    }
    let opened = try FallbackEnvelopeDecryptor(privateKeyPEMs: [current, previous]).decrypt(blob)
    let object = try JSONSerialization.jsonObject(with: opened) as! [String: Any]
    XCTAssertEqual(object["tit"] as? String, "Sealed before the rotation")
  }

  func testAMissingOrUnparsableKeyIsSkippedAndNoKeyThrows() throws {
    let previous = try phonePEM("TEST-ONLY-keypair-phone-prev.json")
    let blob = try sealed("phone-hub-sealed-for-previous-key")
    let decryptor = FallbackEnvelopeDecryptor(privateKeyPEMs: ["not a pem", previous])
    XCTAssertFalse(decryptor.isEmpty)
    XCTAssertNoThrow(try decryptor.decrypt(blob))
    let none = FallbackEnvelopeDecryptor(privateKeyPEMs: [])
    XCTAssertTrue(none.isEmpty)
    XCTAssertThrowsError(try none.decrypt(blob)) { XCTAssertEqual($0 as? EnvelopeError, .keyUnwrapFailed) }
  }

  func testATamperedBlobDoesNotFallThroughToThePreviousKey() throws {
    let current = try phonePEM("TEST-ONLY-keypair-phone.json")
    let previous = try phonePEM("TEST-ONLY-keypair-phone-prev.json")
    let encoded = try sealed("phone-hub-sealed")
    var wire = try JSONSerialization.jsonObject(with: Data(base64Encoded: encoded)!) as! [String: String]
    var tag = Data(base64Encoded: wire["t"]!)!
    tag[tag.startIndex] ^= 0x01
    wire["t"] = tag.base64EncodedString()
    let forged = try JSONSerialization.data(withJSONObject: wire).base64EncodedString()
    XCTAssertThrowsError(try FallbackEnvelopeDecryptor(privateKeyPEMs: [current, previous]).decrypt(forged)) {
      XCTAssertEqual($0 as? EnvelopeError, .authenticationFailed)
    }
  }

  func testRegistrationStoreHandsTheExtensionCurrentThenPrevious() throws {
    let config = PushKitConfig(
      appGroup: "group.test", keychainGroup: "test.pushkit", servicePrefix: "pk-test", databasePath: "x/y.db",
      darwinNotificationName: "test.saved", categoryId: "DYNAMIC", teamId: "TEAM123456")
    let store = InMemorySecretStore()
    let pair = PushKeyPair(config: config, store: store)
    try pair.commit(fingerprint: try pair.ensure().fingerprint)
    try pair.commit(fingerprint: try pair.ensure(rotate: true).fingerprint)
    let registrations = RegistrationStore(config: config, store: store, cacheDirectory: TestCaches.directory)
    XCTAssertNotNil(try registrations.privateKeyPem())
    XCTAssertNotNil(try registrations.previousPrivateKeyPem())
    XCTAssertNotEqual(try registrations.privateKeyPem(), try registrations.previousPrivateKeyPem())
  }
}

private extension Data {
  init?(base64URL string: String) {
    var normalized = string.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    normalized += String(repeating: "=", count: (4 - normalized.count % 4) % 4)
    self.init(base64Encoded: normalized)
  }

  init(sha256 data: Data) { self = Data(SHA256.hash(data: data)) }

  var base64URLString: String {
    base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}
