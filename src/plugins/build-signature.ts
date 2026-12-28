/**
 * build-signature — whether an app build is the one its signature speaks for (planning#909). Pure: the text that was
 * signed, the verifier and the known keys are handed in. It answers, and decides nothing.
 */
import type { SignedBuild } from './build-proof.js'

/**
 * `unsigned`: no signature, or names no signature can speak for. `unknown`: a checksum is missing or the verifier broke, so
 * nothing can be said yet; ask again later, never refuse. `unknown-key`: signed with a key this app does not have.
 */
export type SignatureVerdict = 'valid' | 'unsigned' | 'unknown' | 'wrong' | 'unknown-key'

export type SigningInput = Omit<SignedBuild, 'signature'>

/** The answer of the text function: the text, a checksum that is missing, or values no signature can be over. */
export type SigningTextResult = { readonly status: 'ok'; readonly text: string } | { readonly status: 'unknown' } | { readonly status: 'refused' }

/** The signed text has ONE definition, shared with whoever signs. It is never written again here. */
export type SigningText = (input: SigningInput) => SigningTextResult

export interface SignatureCheck<Key> {
  /** What the hub, or the proof beside a copy, says of the build. */
  readonly signed: Omit<SignedBuild, 'nativeSha256'>
  /** The checksum of the bytes that are here, not the one in the list; `null` when they could not be hashed. */
  readonly nativeSha256: string | null
  readonly text: SigningText
  /** `signature` is base64 of 64 bytes. A throw says the verifier could not do its work, nothing about the signature. */
  readonly verify: (text: string, signature: string, key: Key) => boolean
  /** The keys this app has, by id. A `Map`: the id comes from the hub, and an object also answers to `constructor`. */
  readonly keys: ReadonlyMap<string, Key>
}

/** Base64 of exactly 64 bytes, written the one way there is. */
const SIGNATURE_SHAPE = /^[A-Za-z0-9+/]{85}[AQgw]==$/

export function checkSignature<Key>({ signed, nativeSha256, text, verify, keys }: SignatureCheck<Key>): SignatureVerdict {
  const { signature, ...names } = signed
  if (signature === null) return 'unsigned'
  if (!SIGNATURE_SHAPE.test(signature.value)) return 'wrong'
  const signedText = text({ ...names, nativeSha256 })
  if (signedText.status === 'refused') return 'unsigned'
  if (signedText.status === 'unknown') return 'unknown'
  const key = keys.get(signature.keyId)
  if (key === undefined) return 'unknown-key'
  try {
    return verify(signedText.text, signature.value, key) ? 'valid' : 'wrong'
  } catch {
    // Its shape was right, so this is the verifier's own trouble.
    return 'unknown'
  }
}
