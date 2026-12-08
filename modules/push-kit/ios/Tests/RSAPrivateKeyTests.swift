import XCTest

@testable import PushKitCore

final class RSAPrivateKeyTests: XCTestCase {
  private func barePEM() throws -> String {
    // The stored value is a JSON string holding the PEM.
    let stored = try Fixtures.privateKey("TEST-ONLY-keypair.json")
    return try JSONSerialization.jsonObject(with: Data(stored.utf8), options: [.fragmentsAllowed]) as! String
  }

  private func pem(label: String, der: Data) -> String {
    "-----BEGIN \(label)-----\n\(der.base64EncodedString())\n-----END \(label)-----"
  }

  func testJSONWrappedPEMAsTheBackendHandsItOut() throws {
    XCTAssertNoThrow(try RSAPrivateKey.secKey(fromPEM: try Fixtures.privateKey("TEST-ONLY-keypair.json")))
  }

  func testBarePEMAndEscapedNewlinesAreAccepted() throws {
    let bare = try barePEM()
    XCTAssertNoThrow(try RSAPrivateKey.secKey(fromPEM: bare))
    XCTAssertNoThrow(try RSAPrivateKey.secKey(fromPEM: bare.replacingOccurrences(of: "\n", with: "\\n")))
  }

  func testPKCS1ContainerWorksAndDecrypts() throws {
    let der = try RSAPrivateKey.pkcs1DER(fromPEM: try barePEM())
    let pkcs1 = pem(label: "RSA PRIVATE KEY", der: der)
    let decryptor = try EnvelopeDecryptor(privateKeyPEM: pkcs1)
    let encoded = try Fixtures.vector("dominevo-actions").userInfo["e"] as! String
    XCTAssertNoThrow(try decryptor.decrypt(encoded))
  }

  func testTruncatedKeyIsRejected() throws {
    let pkcs8 = try Data(base64Encoded: barePEM().components(separatedBy: "\n").dropFirst().dropLast().joined())!
    for cut in [1, 40, pkcs8.count / 2] {
      let truncated = pem(label: "PRIVATE KEY", der: pkcs8.dropLast(cut))
      XCTAssertThrowsError(try RSAPrivateKey.pkcs1DER(fromPEM: truncated), "cut \(cut)") { error in
        XCTAssertEqual(error as? RSAPrivateKeyError, .malformedDER)
      }
    }
  }

  func testTrailingBytesAreRejected() throws {
    let pkcs8 = try Data(base64Encoded: barePEM().components(separatedBy: "\n").dropFirst().dropLast().joined())!
    XCTAssertThrowsError(try RSAPrivateKey.pkcs1DER(fromPEM: pem(label: "PRIVATE KEY", der: pkcs8 + Data([0]))))
  }

  func testNonRSAAlgorithmIsRejected() throws {
    var pkcs8 = try Data(base64Encoded: barePEM().components(separatedBy: "\n").dropFirst().dropLast().joined())!
    // The OID rsaEncryption ends ...01 01 01; turn it into ...01 01 0C (not RSA).
    let oid = Data(DER.rsaEncryptionOID)
    let range = pkcs8.range(of: oid)!
    pkcs8[range.upperBound - 1] = 0x0C
    XCTAssertThrowsError(try RSAPrivateKey.pkcs1DER(fromPEM: pem(label: "PRIVATE KEY", der: pkcs8))) { error in
      XCTAssertEqual(error as? RSAPrivateKeyError, .unsupportedAlgorithm)
    }
  }

  func testNotAPEMOrBadBase64IsRejected() {
    XCTAssertThrowsError(try RSAPrivateKey.pkcs1DER(fromPEM: "")) { XCTAssertEqual($0 as? RSAPrivateKeyError, .notPEM) }
    XCTAssertThrowsError(try RSAPrivateKey.pkcs1DER(fromPEM: "hello")) { XCTAssertEqual($0 as? RSAPrivateKeyError, .notPEM) }
    XCTAssertThrowsError(
      try RSAPrivateKey.pkcs1DER(fromPEM: "-----BEGIN PRIVATE KEY-----\n!!!\n-----END PRIVATE KEY-----")
    ) { XCTAssertEqual($0 as? RSAPrivateKeyError, .invalidBase64) }
    XCTAssertThrowsError(
      try RSAPrivateKey.pkcs1DER(
        fromPEM: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----\n-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----")
    ) { XCTAssertEqual($0 as? RSAPrivateKeyError, .notPEM) }
  }

  func testDERReaderRejectsNonMinimalAndIndefiniteLengths() {
    var indefinite = DER.Reader(Data([0x30, 0x80, 0x00, 0x00]))
    XCTAssertThrowsError(try indefinite.read(tag: DER.sequence))
    var nonMinimal = DER.Reader(Data([0x04, 0x81, 0x01, 0xAA]))
    XCTAssertThrowsError(try nonMinimal.read(tag: DER.octetString))
    var overlong = DER.Reader(Data([0x04, 0x05, 0xAA]))
    XCTAssertThrowsError(try overlong.read(tag: DER.octetString))
  }
}
