/**
 * build-signature — whether an app build is the one its signature speaks for (planning#909). Pure: the text that was
 * signed, the verifier and the known keys are handed in. It answers, and decides nothing.
 */
import type { SignedBuild } from './build-proof.js'

/**
 * `unsigned`: no signature, or names no signature can speak for. `unknown`: a checksum is missing, so nothing can be said
 * yet; ask again later, never refuse. `unknown-key`: signed with a key this app does not have.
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
  /** `signature` is base64. May throw over one it cannot read. */
  readonly verify: (text: string, signature: string, key: Key) => boolean
  /** The key of that id, `null` when this app has none. */
  readonly keyOf: (keyId: string) => Key | null
}

export function checkSignature<Key>({ signed, nativeSha256, text, verify, keyOf }: SignatureCheck<Key>): SignatureVerdict {
  const { signature, ...names } = signed
  if (signature === null) return 'unsigned'
  const signedText = text({ ...names, nativeSha256 })
  if (signedText.status === 'refused') return 'unsigned'
  if (signedText.status === 'unknown') return 'unknown'
  const key = keyOf(signature.keyId)
  if (key === null) return 'unknown-key'
  try {
    return verify(signedText.text, signature.value, key) ? 'valid' : 'wrong'
  } catch {
    // A signature of the wrong length or shape: the verifier refuses to look at it.
    return 'wrong'
  }
}
