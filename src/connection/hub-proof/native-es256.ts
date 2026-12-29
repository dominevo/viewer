/** ES256 by the platform's own library, through the native device key module. */
import type { Es256Verifier } from './es256.js'

/** The part of `dominevo-device-key` that is used here. */
export interface NativeEs256 {
  /** Absent from a build older than the function. */
  readonly verify?: (publicKeySpki: Uint8Array, signature: Uint8Array, message: Uint8Array) => Promise<string>
}

/** `null` when the installed build cannot check a signature: that is not the answer "invalid". */
export function nativeEs256(native: NativeEs256 | null): Es256Verifier | null {
  if (typeof native?.verify !== 'function') return null
  return async ({ publicKey, message, signature }) => {
    const answer = await native.verify?.(publicKey.spki, signature, message)
    if (answer === 'valid') return true
    if (answer === 'invalid') return false
    if (answer === 'unusable-key') throw new Error('The public key cannot be used')
    throw new Error('The native check gave an unknown answer')
  }
}
