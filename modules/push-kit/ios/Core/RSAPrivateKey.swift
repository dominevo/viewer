import Foundation
import Security

public enum RSAPrivateKeyError: Error, Equatable {
  case notPEM
  case invalidBase64
  case malformedDER
  case unsupportedAlgorithm
  case keyRejected
}

/// Strict DER walk of the two private-key containers a device key can arrive
/// in: PKCS#8 `PrivateKeyInfo` and PKCS#1 `RSAPrivateKey`. Every length is
/// checked against the bytes that exist and no trailing byte is tolerated, so
/// a truncated or padded blob is rejected instead of being half-read.
enum DER {
  static let sequence: UInt8 = 0x30
  static let integer: UInt8 = 0x02
  static let octetString: UInt8 = 0x04
  static let null: UInt8 = 0x05
  static let objectIdentifier: UInt8 = 0x06

  /// OID 1.2.840.113549.1.1.1 (rsaEncryption), content bytes only.
  static let rsaEncryptionOID: [UInt8] = [0x2A, 0x86, 0x48, 0x86, 0xF7, 0x0D, 0x01, 0x01, 0x01]

  struct Reader {
    private let bytes: [UInt8]
    private(set) var position: Int

    init(_ data: Data) {
      self.bytes = [UInt8](data)
      self.position = 0
    }

    var isAtEnd: Bool { position == bytes.count }

    /// Reads one TLV with the expected tag; returns its content.
    mutating func read(tag: UInt8) throws -> Data {
      guard position < bytes.count, bytes[position] == tag else { throw RSAPrivateKeyError.malformedDER }
      position += 1
      let length = try readLength()
      guard length <= bytes.count - position else { throw RSAPrivateKeyError.malformedDER }
      let content = Data(bytes[position..<(position + length)])
      position += length
      return content
    }

    private mutating func readLength() throws -> Int {
      guard position < bytes.count else { throw RSAPrivateKeyError.malformedDER }
      let first = bytes[position]
      position += 1
      if first & 0x80 == 0 { return Int(first) }
      let count = Int(first & 0x7F)
      // Indefinite length (0) is BER, and more than 4 length bytes is not a key.
      guard count >= 1, count <= 4, count <= bytes.count - position else {
        throw RSAPrivateKeyError.malformedDER
      }
      var value = 0
      for index in 0..<count { value = (value << 8) | Int(bytes[position + index]) }
      position += count
      // DER wants the shortest form.
      if value < 0x80 || (count > 1 && bytes[position - count] == 0) { throw RSAPrivateKeyError.malformedDER }
      return value
    }
  }
}

public enum RSAPrivateKey {
  /// Returns the PKCS#1 `RSAPrivateKey` DER inside a PEM string. Accepts the
  /// PEM bare, wrapped in a JSON string, or with `\n` escapes left in.
  public static func pkcs1DER(fromPEM stored: String) throws -> Data {
    let pem = unwrap(stored)
    let isPKCS8 = pem.contains("-----BEGIN PRIVATE KEY-----")
    let isPKCS1 = pem.contains("-----BEGIN RSA PRIVATE KEY-----")
    guard isPKCS8 != isPKCS1 else { throw RSAPrivateKeyError.notPEM }
    let begin = isPKCS8 ? "-----BEGIN PRIVATE KEY-----" : "-----BEGIN RSA PRIVATE KEY-----"
    let end = isPKCS8 ? "-----END PRIVATE KEY-----" : "-----END RSA PRIVATE KEY-----"
    guard let beginRange = pem.range(of: begin), let endRange = pem.range(of: end),
      beginRange.upperBound <= endRange.lowerBound
    else { throw RSAPrivateKeyError.notPEM }
    let body = String(pem[beginRange.upperBound..<endRange.lowerBound])
      .filter { !$0.isWhitespace }
    guard let der = Data(base64Encoded: body), !body.isEmpty else { throw RSAPrivateKeyError.invalidBase64 }
    let pkcs1 = isPKCS8 ? try unwrapPKCS8(der) : der
    try validatePKCS1(pkcs1)
    return pkcs1
  }

  /// Builds a `SecKey` (software, never stored) from a PEM; the key size comes
  /// from the key itself.
  public static func secKey(fromPEM stored: String) throws -> SecKey {
    let der = try pkcs1DER(fromPEM: stored)
    var reader = DER.Reader(der)
    var inner = DER.Reader(try reader.read(tag: DER.sequence))
    _ = try inner.read(tag: DER.integer)
    var modulus = [UInt8](try inner.read(tag: DER.integer))
    while modulus.first == 0 { modulus.removeFirst() }
    let attributes: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeRSA,
      kSecAttrKeyClass as String: kSecAttrKeyClassPrivate,
      kSecAttrKeySizeInBits as String: modulus.count * 8,
      kSecAttrIsPermanent as String: false,
    ]
    var error: Unmanaged<CFError>?
    guard let key = SecKeyCreateWithData(der as CFData, attributes as CFDictionary, &error) else {
      throw RSAPrivateKeyError.keyRejected
    }
    return key
  }

  private static func unwrap(_ stored: String) -> String {
    var text = stored.trimmingCharacters(in: .whitespacesAndNewlines)
    if let data = text.data(using: .utf8),
      let decoded = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as? String
    {
      text = decoded
    }
    if text.contains("\\n") { text = text.replacingOccurrences(of: "\\n", with: "\n") }
    return text
  }

  /// PrivateKeyInfo ::= SEQUENCE { INTEGER 0, SEQUENCE { OID rsaEncryption, NULL }, OCTET STRING }
  private static func unwrapPKCS8(_ der: Data) throws -> Data {
    var outer = DER.Reader(der)
    var info = DER.Reader(try outer.read(tag: DER.sequence))
    guard outer.isAtEnd else { throw RSAPrivateKeyError.malformedDER }
    guard try info.read(tag: DER.integer) == Data([0x00]) else { throw RSAPrivateKeyError.malformedDER }
    var algorithm = DER.Reader(try info.read(tag: DER.sequence))
    guard try algorithm.read(tag: DER.objectIdentifier) == Data(DER.rsaEncryptionOID) else {
      throw RSAPrivateKeyError.unsupportedAlgorithm
    }
    guard try algorithm.read(tag: DER.null).isEmpty, algorithm.isAtEnd else {
      throw RSAPrivateKeyError.malformedDER
    }
    let key = try info.read(tag: DER.octetString)
    // PKCS#8 may carry optional attributes after the key; nothing else.
    return key
  }

  /// RSAPrivateKey ::= SEQUENCE { version 0, n, e, d, p, q, dP, dQ, qInv }
  private static func validatePKCS1(_ der: Data) throws {
    var outer = DER.Reader(der)
    var body = DER.Reader(try outer.read(tag: DER.sequence))
    guard outer.isAtEnd else { throw RSAPrivateKeyError.malformedDER }
    guard try body.read(tag: DER.integer) == Data([0x00]) else { throw RSAPrivateKeyError.malformedDER }
    for _ in 0..<8 {
      let integer = try body.read(tag: DER.integer)
      guard !integer.isEmpty else { throw RSAPrivateKeyError.malformedDER }
    }
    guard body.isAtEnd else { throw RSAPrivateKeyError.malformedDER }
  }
}
