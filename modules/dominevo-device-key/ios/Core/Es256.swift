import CryptoKit
import Foundation

/// The check of an ES256 signature: ECDSA on P-256 with SHA-256. Foundation and CryptoKit only, no state, so that any
/// target of the app can compile this file.
enum Es256 {
  enum Outcome: String {
    case valid
    case invalid
    /// Not a P-256 public key in the one form taken here: this says nothing about the signature.
    case unusableKey = "unusable-key"
  }

  /// Bytes. The texts signed here have a few hundred.
  static let maxMessageLength = 4_096
  private static let signatureLength = 64
  private static let spkiLength = 91
  /// `SEQUENCE { SEQUENCE { id-ecPublicKey, prime256v1 }, BIT STRING { 04 …`: the uncompressed point follows.
  private static let spkiPrefix: [UInt8] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce,
    0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
  ]

  /// - Parameters:
  ///   - publicKeySpki: SubjectPublicKeyInfo, DER, with an uncompressed point.
  ///   - signature: `r || s`, 64 bytes. An `s` in the upper half of its range is taken.
  ///   - message: the text itself, not its hash. One over the limit is `invalid`, whoever signed it.
  static func verify(publicKeySpki: Data, signature: Data, message: Data) -> Outcome {
    guard publicKeySpki.count == spkiLength, publicKeySpki.starts(with: spkiPrefix) else { return .unusableKey }
    guard signature.count == signatureLength, message.count <= maxMessageLength else { return .invalid }
    // Refuses a point that is not on the curve.
    guard let key = try? P256.Signing.PublicKey(derRepresentation: publicKeySpki) else { return .unusableKey }
    guard let pair = try? P256.Signing.ECDSASignature(rawRepresentation: signature) else { return .invalid }
    return key.isValidSignature(pair, for: message) ? .valid : .invalid
  }
}
