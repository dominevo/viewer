/** ES256 by WebCrypto. */
import type { Es256Verifier } from './es256.js'

const CURVE = { name: 'ECDSA', namedCurve: 'P-256' }
const SIGNATURE = { name: 'ECDSA', hash: 'SHA-256' }

/** What is used of `crypto.subtle`. */
export type WebEs256 = Pick<SubtleCrypto, 'importKey' | 'verify'>

/** How `importKey` refuses the key itself; every other failure is the library's. */
const isUnusableKey = (error: unknown): boolean => error instanceof Error && error.name === 'DataError'

/** `null` without WebCrypto (a browser has it only on a secure page): that is not the answer "invalid". */
export function webCryptoEs256(subtle: WebEs256 | undefined): Es256Verifier | null {
  if (subtle === undefined) return null
  return async ({ publicKey, message, signature }) => {
    let key: CryptoKey
    try {
      key = await subtle.importKey('spki', new Uint8Array(publicKey.spki), CURVE, false, ['verify'])
    } catch (error: unknown) {
      if (isUnusableKey(error)) return 'unusable-key'
      throw error
    }
    return (await subtle.verify(SIGNATURE, key, new Uint8Array(signature), new Uint8Array(message))) ? 'valid' : 'invalid'
  }
}
