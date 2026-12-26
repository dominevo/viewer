import CryptoKit
import Foundation
import XCTest

@testable import PushKitCore

/// Seals like the hub does, for the public half of a key this phone made.
enum LiveSeal {
  static let config = PushKitConfig(
    appGroup: "group.test", keychainGroup: "test.keys", servicePrefix: "pk", databasePath: "a/b.db",
    darwinNotificationName: "n", categoryId: "c", teamId: "TEAM")

  static func commit(_ store: InMemorySecretStore, slot: PushSlot) throws -> PushPublicKey {
    let pair = PushKeyPair(config: config, store: store, slot: slot)
    let key = try pair.ensure(rotate: false)
    try pair.commit(fingerprint: key.fingerprint)
    return key
  }

  static func seal(_ object: [String: Any], store: InMemorySecretStore, slot: PushSlot) throws -> String {
    let pem = try XCTUnwrap(RegistrationStore(config: config, store: store, slot: slot, cacheDirectory: TestCaches.directory).privateKeyPem())
    let publicKey = try XCTUnwrap(SecKeyCopyPublicKey(try RSAPrivateKey.secKey(fromPEM: pem)))
    let aes = SymmetricKey(size: .bits256)
    let nonce = AES.GCM.Nonce()
    let box = try AES.GCM.seal(try JSONSerialization.data(withJSONObject: object), using: aes, nonce: nonce)
    let raw = aes.withUnsafeBytes { Data($0) }
    let wrapped = try XCTUnwrap(SecKeyCreateEncryptedData(publicKey, .rsaEncryptionOAEPSHA256, raw as CFData, nil) as Data?)
    let wire = [
      "k": wrapped.base64EncodedString(), "i": Data(nonce).base64EncodedString(), "p": box.ciphertext.base64EncodedString(),
      "t": box.tag.base64EncodedString(),
    ]
    return try JSONSerialization.data(withJSONObject: wire).base64EncodedString()
  }
}
