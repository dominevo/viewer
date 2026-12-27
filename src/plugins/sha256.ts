/**
 * SHA-256 of a downloaded bundle, by the crypto module every app build carries: native code on a phone, off the JS
 * thread. In a browser it needs a secure page, and rejects on a plain-http one (`verify-build.ts` decides what then).
 */
import * as ExpoCrypto from 'expo-crypto'

/** Lowercase hex, over the UTF-8 bytes of `text`. */
export async function sha256Hex(text: string): Promise<string> {
  return (await ExpoCrypto.digestStringAsync(ExpoCrypto.CryptoDigestAlgorithm.SHA256, text)).toLowerCase()
}
