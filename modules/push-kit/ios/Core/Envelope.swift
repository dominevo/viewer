import CryptoKit
import Foundation
import Security

public enum EnvelopeError: Error, Equatable {
  case invalidEncoding
  case invalidEnvelope
  case keyUnwrapFailed
  case authenticationFailed
  case invalidPlaintext
}

/// The sealed form the hub produces for one device:
/// `base64(JSON{ k, i, p, t })` where `k` is a random AES-256 key wrapped with
/// RSA-OAEP (SHA-256) for the device public key, `i` the 12-byte GCM nonce,
/// `p` the ciphertext and `t` the 16-byte tag. Fields are standard base64.
public struct Envelope: Equatable {
  public static let nonceLength = 12
  public static let tagLength = 16
  public static let allowedKeyLengths: Set<Int> = [16, 24, 32]

  public let wrappedKey: Data
  public let nonce: Data
  public let ciphertext: Data
  public let tag: Data

  private struct Wire: Decodable {
    let k: String
    let i: String
    let p: String
    let t: String
  }

  public init(wrappedKey: Data, nonce: Data, ciphertext: Data, tag: Data) {
    self.wrappedKey = wrappedKey
    self.nonce = nonce
    self.ciphertext = ciphertext
    self.tag = tag
  }

  /// Parses the transport string. Throws instead of returning nil so the
  /// caller can tell "not an envelope" from "no key".
  public init(encoded: String) throws {
    guard let json = Base64Codec.decode(encoded) else { throw EnvelopeError.invalidEncoding }
    guard let wire = try? JSONDecoder().decode(Wire.self, from: json),
      let wrappedKey = Base64Codec.decode(wire.k),
      let nonce = Base64Codec.decode(wire.i),
      let ciphertext = Base64Codec.decode(wire.p),
      let tag = Base64Codec.decode(wire.t),
      nonce.count == Envelope.nonceLength,
      tag.count == Envelope.tagLength
    else { throw EnvelopeError.invalidEnvelope }
    self.init(wrappedKey: wrappedKey, nonce: nonce, ciphertext: ciphertext, tag: tag)
  }
}

public struct EnvelopeDecryptor {
  private let privateKey: SecKey

  public init(privateKey: SecKey) {
    self.privateKey = privateKey
  }

  public init(privateKeyPEM: String) throws {
    self.init(privateKey: try RSAPrivateKey.secKey(fromPEM: privateKeyPEM))
  }

  /// Returns the plaintext bytes. Any tampering (key, nonce, ciphertext or
  /// tag) throws; a partial plaintext is never returned.
  public func decrypt(_ encoded: String) throws -> Data {
    try decrypt(Envelope(encoded: encoded))
  }

  public func decrypt(_ envelope: Envelope) throws -> Data {
    var error: Unmanaged<CFError>?
    guard
      let unwrapped = SecKeyCreateDecryptedData(
        privateKey, .rsaEncryptionOAEPSHA256, envelope.wrappedKey as CFData, &error) as Data?
    else { throw EnvelopeError.keyUnwrapFailed }
    guard Envelope.allowedKeyLengths.contains(unwrapped.count) else { throw EnvelopeError.keyUnwrapFailed }
    do {
      let box = try AES.GCM.SealedBox(
        nonce: AES.GCM.Nonce(data: envelope.nonce), ciphertext: envelope.ciphertext, tag: envelope.tag)
      return try AES.GCM.open(box, using: SymmetricKey(data: unwrapped))
    } catch {
      throw EnvelopeError.authenticationFailed
    }
  }

  public func decryptJSONObject(_ encoded: String) throws -> [String: Any] {
    let plaintext = try decrypt(encoded)
    guard let object = try? JSONSerialization.jsonObject(with: plaintext) as? [String: Any] else {
      throw EnvelopeError.invalidPlaintext
    }
    return object
  }
}
