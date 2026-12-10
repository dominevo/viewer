import CryptoKit
import Foundation
import Security

public enum PushKeyPairError: Error, Equatable {
  case generationFailed
  case noStagedKey
  case fingerprintMismatch
}

/// The public half of a device key as the hub imports it, plus the stable id
/// both sides use to tell which key is current.
public struct PushPublicKey: Equatable {
  /// JSON text of `{alg, e, ext, kty, n}`; n and e are base64url, no padding.
  public let jwk: String
  /// `base64url(SHA256(n || e))`, with n and e as unsigned big-endian bytes.
  public let fingerprint: String
}

/// A freshly generated key. The PEM is the only copy of the private half and
/// never leaves the module.
struct GeneratedPushKey {
  let pem: String
  let publicKey: PushPublicKey
}

/// Key pair of one device: generated on the phone, private half in the shared
/// keychain, public half sent to the hub. Three slots:
///   current  - what the extension opens pushes with
///   next     - staged by a rotation, not used until the hub acknowledged it
///   prev     - the key a commit replaced, kept so a push sealed before the
///              hub switched still opens
public struct PushKeyPair {
  private let config: PushKitConfig
  private let store: SecretStore
  private let slot: PushSlot

  /// `slot` defaults to the legacy one, the single shared key of an earlier build.
  public init(config: PushKitConfig, store: SecretStore, slot: PushSlot = .legacy) {
    self.config = config
    self.store = store
    self.slot = slot
  }

  public init(config: PushKitConfig, slot: PushSlot = .legacy) {
    self.init(config: config, store: KeychainSecretStore(config: config), slot: slot)
  }

  private var currentService: String { slot.scoped(config.privateKeyService) }
  private var nextService: String { slot.scoped(config.privateKeyNextService) }
  private var prevService: String { slot.scoped(config.privateKeyPrevService) }
  private var index: PushKeyIndex { PushKeyIndex(config: config, store: store) }

  // MARK: slots

  /// The key to hand the hub. `rotate` stages a new one (replacing a staged
  /// one); without it a staged key, else the current one, is returned, and a
  /// device with neither gets a staged first key. Writes only to `next`.
  public func ensure(rotate: Bool = false) throws -> PushPublicKey {
    if !rotate {
      if let staged = try read(nextService) { return try PushKeyPair.publicKey(fromPEM: staged) }
      if let current = try read(currentService) { return try PushKeyPair.publicKey(fromPEM: current) }
    }
    let generated = try PushKeyPair.generate()
    try write(generated.pem, service: nextService)
    try index.add(slot)
    return generated.publicKey
  }

  /// Makes the staged key current once the hub holds it. The old current key
  /// moves to `prev` first, so a crash in between never leaves no key.
  public func commit(fingerprint: String) throws {
    guard let staged = try read(nextService) else { throw PushKeyPairError.noStagedKey }
    guard try PushKeyPair.publicKey(fromPEM: staged).fingerprint == fingerprint else {
      throw PushKeyPairError.fingerprintMismatch
    }
    if let current = try read(currentService) { try write(current, service: prevService) }
    try write(staged, service: currentService)
    try store.remove(service: nextService)
    try index.add(slot)
  }

  public func currentFingerprint() throws -> String? {
    try read(currentService).map { try PushKeyPair.publicKey(fromPEM: $0).fingerprint }
  }

  public func stagedFingerprint() throws -> String? {
    try read(nextService).map { try PushKeyPair.publicKey(fromPEM: $0).fingerprint }
  }

  /// Ends the grace period of a replaced key.
  public func dropPrevious() throws {
    try store.remove(service: prevService)
    try index.refresh()
  }

  /// Removes this slot's keys only.
  public func clear() throws {
    for service in [currentService, nextService, prevService] { try store.remove(service: service) }
    try index.drop(slot)
  }

  private func read(_ service: String) throws -> String? {
    guard let data = try store.read(service: service) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  private func write(_ pem: String, service: String) throws { try store.write(Data(pem.utf8), service: service) }

  // MARK: key material

  static func generate() throws -> GeneratedPushKey {
    let attributes: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
      kSecAttrKeySizeInBits as String: 2048,
      kSecAttrIsPermanent as String: false,
    ]
    var error: Unmanaged<CFError>?
    guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, &error),
      let der = SecKeyCopyExternalRepresentation(key, &error) as Data?
    else { throw PushKeyPairError.generationFailed }
    let pem = pemEncode(der)
    return GeneratedPushKey(pem: pem, publicKey: try publicKey(fromPEM: pem))
  }

  /// `-----BEGIN RSA PRIVATE KEY-----` (PKCS#1), 64-column body.
  static func pemEncode(_ pkcs1DER: Data) -> String {
    let body = pkcs1DER.base64EncodedString(options: [.lineLength64Characters, .endLineWithLineFeed])
    return "-----BEGIN RSA PRIVATE KEY-----\n\(body)\n-----END RSA PRIVATE KEY-----\n"
  }

  /// n and e of any PEM `RSAPrivateKey.pkcs1DER` accepts.
  public static func publicKey(fromPEM pem: String) throws -> PushPublicKey {
    let der = try RSAPrivateKey.pkcs1DER(fromPEM: pem)
    var outer = DER.Reader(der)
    var body = DER.Reader(try outer.read(tag: DER.sequence))
    _ = try body.read(tag: DER.integer)
    let n = stripLeadingZeros(try body.read(tag: DER.integer))
    let e = stripLeadingZeros(try body.read(tag: DER.integer))
    let jwk: [String: Any] = ["kty": "RSA", "n": base64url(n), "e": base64url(e), "alg": "RSA-OAEP-256", "ext": true]
    let data = try JSONSerialization.data(withJSONObject: jwk, options: [.sortedKeys, .withoutEscapingSlashes])
    let digest = SHA256.hash(data: n + e)
    return PushPublicKey(jwk: String(decoding: data, as: UTF8.self), fingerprint: base64url(Data(digest)))
  }

  private static func stripLeadingZeros(_ integer: Data) -> Data {
    var bytes = [UInt8](integer)
    while bytes.count > 1, bytes.first == 0 { bytes.removeFirst() }
    return Data(bytes)
  }

  private static func base64url(_ data: Data) -> String {
    data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}

/// Opens an envelope with the first key that can unwrap it. Only a key that
/// cannot unwrap (`keyUnwrapFailed`: it is not the one the hub sealed for)
/// moves on to the next; a tampered blob or a malformed one stops at once, so
/// the previous key is a rotation grace period, not a second chance.
public struct FallbackEnvelopeDecryptor {
  private let decryptors: [EnvelopeDecryptor]

  /// A PEM that does not parse is skipped, like an absent one.
  public init(privateKeyPEMs: [String]) {
    self.decryptors = privateKeyPEMs.compactMap { try? EnvelopeDecryptor(privateKeyPEM: $0) }
  }

  public var isEmpty: Bool { decryptors.isEmpty }

  public func decrypt(_ encoded: String) throws -> Data {
    guard !decryptors.isEmpty else { throw EnvelopeError.keyUnwrapFailed }
    var last: Error = EnvelopeError.keyUnwrapFailed
    for decryptor in decryptors {
      do { return try decryptor.decrypt(encoded) } catch EnvelopeError.keyUnwrapFailed {
        last = EnvelopeError.keyUnwrapFailed
      }
    }
    throw last
  }
}
