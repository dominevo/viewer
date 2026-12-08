import CryptoKit
import Security
import XCTest

@testable import PushKitCore

final class EnvelopeTests: XCTestCase {
  func testEveryBackendVectorDecryptsToItsPlaintext() throws {
    var sealed = 0
    for name in Fixtures.vectorNames {
      let vector = try Fixtures.vector(name)
      guard let encoded = vector.userInfo["e"] as? String else { continue }
      sealed += 1
      let opened = try Fixtures.decryptor(vector.keyFile).decryptJSONObject(encoded)
      jsonEqual(opened, vector.plaintext as Any)
    }
    XCTAssertGreaterThanOrEqual(sealed, 4)
  }

  func testUnicodeSurvives() throws {
    let vector = try Fixtures.vector("unicode-and-api-actions")
    let opened = try Fixtures.decryptor().decryptJSONObject(vector.userInfo["e"] as! String)
    XCTAssertEqual(opened["tit"] as? String, "Cancello — città")
    XCTAssertEqual(opened["bdy"] as? String, "Movimento rilevato 🚪 \u{201C}OK\u{201D}")
  }

  func testBlobSealedForAnotherKeyIsRejected() throws {
    let vector = try Fixtures.vector("sealed-for-another-key")
    XCTAssertTrue(vector.sealedForOtherKey)
    XCTAssertThrowsError(try Fixtures.decryptor().decrypt(vector.userInfo["e"] as! String)) { error in
      XCTAssertEqual(error as? EnvelopeError, .keyUnwrapFailed)
    }
    // And it opens with its own key: the vector itself is sound.
    XCTAssertNoThrow(try Fixtures.decryptor(vector.keyFile).decrypt(vector.userInfo["e"] as! String))
  }

  func testUrlSafeBase64OfTheBlobIsAccepted() throws {
    // An unknown extra field makes the outer base64 contain both `+` and `/`.
    let encoded = try Fixtures.vector("dominevo-actions").userInfo["e"] as! String
    var wire = try JSONSerialization.jsonObject(with: Data(base64Encoded: encoded)!) as! [String: String]
    wire["z"] = "~~~???"
    let standard = try JSONSerialization.data(withJSONObject: wire).base64EncodedString()
    XCTAssertTrue(standard.contains("+") && standard.contains("/"))
    XCTAssertNoThrow(try Fixtures.decryptor().decrypt(standard))
    let urlSafe = standard.replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
    XCTAssertNoThrow(try Fixtures.decryptor().decrypt(urlSafe))
  }

  /// A device key sealed by something other than the hub: any AES length the
  /// cipher would accept is not enough, only 128/192/256 bits are.
  private func sealed(withKeyLength length: Int) throws -> String {
    let pem = try JSONSerialization.jsonObject(
      with: Data(try Fixtures.privateKey("TEST-ONLY-keypair.json").utf8), options: [.fragmentsAllowed]) as! String
    let publicKey = SecKeyCopyPublicKey(try RSAPrivateKey.secKey(fromPEM: pem))!
    var aes = Data(count: length)
    _ = aes.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, length, $0.baseAddress!) }
    let wrapped = SecKeyCreateEncryptedData(publicKey, .rsaEncryptionOAEPSHA256, aes as CFData, nil)! as Data
    let nonce = Data(count: 12)
    let box = try AES.GCM.seal(Data("{}".utf8), using: [16, 24, 32].contains(length) ? SymmetricKey(data: aes) : SymmetricKey(size: .bits256), nonce: AES.GCM.Nonce(data: nonce))
    let wire = ["k": wrapped.base64EncodedString(), "i": nonce.base64EncodedString(),
                "p": box.ciphertext.base64EncodedString(), "t": box.tag.base64EncodedString()]
    return try JSONSerialization.data(withJSONObject: wire).base64EncodedString()
  }

  func testUnwrappedKeyMustBeAnAESLength() throws {
    let decryptor = try Fixtures.decryptor()
    XCTAssertNoThrow(try decryptor.decrypt(try sealed(withKeyLength: 32)))
    XCTAssertNoThrow(try decryptor.decrypt(try sealed(withKeyLength: 16)))
    XCTAssertThrowsError(try decryptor.decrypt(try sealed(withKeyLength: 20))) { error in
      XCTAssertEqual(error as? EnvelopeError, .keyUnwrapFailed)
    }
  }

  // MARK: tampering — each field of the sealed envelope is authenticated

  private func tampered(_ field: String, _ mutate: (inout Data) -> Void) throws -> String {
    let encoded = try Fixtures.vector("dominevo-actions").userInfo["e"] as! String
    var wire = try JSONSerialization.jsonObject(with: Data(base64Encoded: encoded)!) as! [String: String]
    var bytes = Data(base64Encoded: wire[field]!)!
    mutate(&bytes)
    wire[field] = bytes.base64EncodedString()
    return try JSONSerialization.data(withJSONObject: wire).base64EncodedString()
  }

  func testFlippedByteInAnyFieldIsRejected() throws {
    let decryptor = try Fixtures.decryptor()
    for field in ["k", "i", "p", "t"] {
      let blob = try tampered(field) { $0[$0.startIndex + 3] ^= 0x01 }
      XCTAssertThrowsError(try decryptor.decrypt(blob), "field \(field)")
    }
  }

  func testTamperedCiphertextAndTagFailAuthentication() throws {
    let decryptor = try Fixtures.decryptor()
    for field in ["p", "t"] {
      let blob = try tampered(field) { $0[$0.startIndex] ^= 0x80 }
      XCTAssertThrowsError(try decryptor.decrypt(blob)) { error in
        XCTAssertEqual(error as? EnvelopeError, .authenticationFailed)
      }
    }
  }

  func testWrongNonceOrTagLengthIsAnInvalidEnvelope() throws {
    let decryptor = try Fixtures.decryptor()
    for field in ["i", "t"] {
      let blob = try tampered(field) { $0.removeLast() }
      XCTAssertThrowsError(try decryptor.decrypt(blob)) { error in
        XCTAssertEqual(error as? EnvelopeError, .invalidEnvelope)
      }
    }
  }

  func testGarbageAndStructurallyWrongInputIsRejected() throws {
    let decryptor = try Fixtures.decryptor()
    XCTAssertThrowsError(try decryptor.decrypt("")) { XCTAssertEqual($0 as? EnvelopeError, .invalidEncoding) }
    XCTAssertThrowsError(try decryptor.decrypt("not base64 !!")) { XCTAssertEqual($0 as? EnvelopeError, .invalidEncoding) }
    let notAnEnvelope = Data("{\"k\":\"AAAA\"}".utf8).base64EncodedString()
    XCTAssertThrowsError(try decryptor.decrypt(notAnEnvelope)) { XCTAssertEqual($0 as? EnvelopeError, .invalidEnvelope) }
    let wrongTypes = Data("{\"k\":1,\"i\":2,\"p\":3,\"t\":4}".utf8).base64EncodedString()
    XCTAssertThrowsError(try decryptor.decrypt(wrongTypes)) { XCTAssertEqual($0 as? EnvelopeError, .invalidEnvelope) }
  }
}
