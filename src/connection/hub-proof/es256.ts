/**
 * What a proof needs from an ES256 library (ECDSA on P-256 with SHA-256), and the one form of key it takes.
 */
import { base64UrlToBytes } from './base64url-decode.js'

export interface P256PublicKey {
  /** SubjectPublicKeyInfo, DER, 91 bytes: what WebCrypto and the platforms import. */
  readonly spki: Uint8Array
  /** The uncompressed point, 65 bytes, `04 || x || y`: what a JavaScript library takes. */
  readonly point: Uint8Array
}

export interface Es256Input {
  readonly publicKey: P256PublicKey
  /** The text itself, not its hash. */
  readonly message: Uint8Array
  /** 64 bytes, `r || s`. */
  readonly signature: Uint8Array
}

/** `unusable-key`: the library does not take this key, so the signature was not looked at. */
export type Es256Verdict = 'valid' | 'invalid' | 'unusable-key'

/**
 * `valid` only for a valid signature. It must:
 *  - hash the message itself;
 *  - accept an `s` in the upper half of its range (some libraries refuse it unless told otherwise);
 *  - never say `valid` for a point that is not on the curve or an `r` or `s` out of range;
 *  - throw when the library fails.
 *
 * An app that cannot check a signature has no verifier, `null` (`app-es256.ts`): never one that answers `invalid`.
 */
export type Es256Verifier = (input: Es256Input) => Promise<Es256Verdict>

/** `SEQUENCE { SEQUENCE { id-ecPublicKey, prime256v1 }, BIT STRING { 04 …` */
const P256_SPKI_PREFIX: readonly number[] = [
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce,
  0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
]
const POINT_LENGTH = 65
const SPKI_LENGTH = P256_SPKI_PREFIX.length - 1 + POINT_LENGTH

/** A P-256 key with an uncompressed point, from base64url without padding; `null` for any other key. */
export function parseP256PublicKey(publicKeySpki: string): P256PublicKey | null {
  const spki = base64UrlToBytes(publicKeySpki)
  if (spki?.length !== SPKI_LENGTH) return null
  if (!P256_SPKI_PREFIX.every((byte, index) => spki[index] === byte)) return null
  return { spki, point: spki.slice(-POINT_LENGTH) }
}
