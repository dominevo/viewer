/**
 * Is the hub whose key the app keeps the one that answers at this address? The one way into this folder.
 *
 * It asks and it checks, so the address, the nonce and the verdict stay together: the result names the origin it is
 * about, and says nothing of any other address.
 */
import { checkHubProof, type HubProofVerdict } from './check.js'
import { parseP256PublicKey, type Es256Verifier } from './es256.js'
import { hubOrigin, type HubOriginRefusal } from './origin.js'
import { askHubForProof, type HubProofAnswer, type HubProofRequestDeps } from './request.js'
import type { HubProofRefusalWord, HubProofVia } from './wire.js'

export interface ProveHubDeps extends HubProofRequestDeps {
  /** `null` in a build that cannot check a signature. */
  readonly verify: Es256Verifier | null
  /** Milliseconds since 1970 on the clock of this device. */
  readonly wallNow: () => number
}

export interface HubProved {
  readonly proved: true
  readonly origin: string
  readonly keyId: string
  readonly via: HubProofVia
  /** The hub's clock minus ours. For a log line; it never decides. */
  readonly clockAheadMs: number
}

export type HubProofFailure =
  /** The kept key itself: no answer of a hub was judged. */
  | { readonly kind: 'unusable-key' }
  /** This device could not do its part. It says nothing about the hub. */
  | { readonly kind: 'cannot-check'; readonly why: 'no-verifier' | 'no-random' | 'failed' | 'timeout' }
  | { readonly kind: 'unreachable'; readonly why: 'no-answer' | 'cut-off' | 'timeout' }
  /** Something answered, and not with a proof. */
  | { readonly kind: 'no-proof'; readonly why: 'redirect' | 'too-large' | 'no-body' | 'format' }
  | {
      readonly kind: 'refused'
      readonly status: number
      readonly word: HubProofRefusalWord | null
      readonly retryAfterSeconds: number | null
    }
  /** A proof came and is not one of this hub for this address. */
  | { readonly kind: 'false'; readonly why: 'signature' }
  /** The hub signed it, but was not reached the way this address is reached. */
  | { readonly kind: 'false'; readonly why: 'way-in'; readonly via: HubProofVia; readonly clockAheadMs: number }

export type HubProofResult =
  | HubProved
  /** No origin: the address cannot be spelled as one. */
  | { readonly proved: false; readonly kind: 'address'; readonly why: HubOriginRefusal }
  | ({ readonly proved: false; readonly origin: string } & HubProofFailure)

type NotAnswered = Exclude<HubProofAnswer, { readonly answered: true }>
type NotProved = Exclude<HubProofVerdict, { readonly ok: true }>

function notAnswered(origin: string, answer: NotAnswered): HubProofResult {
  switch (answer.reason) {
    case 'address':
      return { proved: false, kind: 'address', why: answer.why }
    case 'no-random':
      return { proved: false, origin, kind: 'cannot-check', why: 'no-random' }
    case 'unreachable':
      return { proved: false, origin, kind: 'unreachable', why: answer.why }
    case 'timeout':
      return { proved: false, origin, kind: 'unreachable', why: 'timeout' }
    case 'refused': {
      const { status, word, retryAfterSeconds } = answer
      return { proved: false, origin, kind: 'refused', status, word, retryAfterSeconds }
    }
    default:
      return { proved: false, origin, kind: 'no-proof', why: answer.reason }
  }
}

function notProved(origin: string, verdict: NotProved): HubProofResult {
  switch (verdict.reason) {
    case 'nonce':
      // The app slept between the answer and here.
      return { proved: false, origin, kind: 'unreachable', why: 'timeout' }
    case 'origin':
      return { proved: false, kind: 'address', why: 'not-an-address' }
    case 'format':
      return { proved: false, origin, kind: 'no-proof', why: 'format' }
    case 'signature':
      return { proved: false, origin, kind: 'false', why: 'signature' }
    case 'way-in':
      return { proved: false, origin, kind: 'false', why: 'way-in', via: verdict.via, clockAheadMs: verdict.clockAheadMs }
    case 'unusable-key':
      return { proved: false, origin, kind: 'unusable-key' }
    case 'cannot-check':
      return { proved: false, origin, kind: 'cannot-check', why: verdict.why }
  }
}

/**
 * `publicKeySpki`: the key kept for this hub, as it is saved (base64url). Nothing is sent when the address, the key or
 * this build could not lead to a proof. It does not reject.
 */
export async function proveHub(address: string, publicKeySpki: string, deps: ProveHubDeps): Promise<HubProofResult> {
  const { fetch, nonces, verify, wallNow } = deps
  const dialled = hubOrigin(address)
  if (!dialled.ok) return { proved: false, kind: 'address', why: dialled.reason }
  const { origin } = dialled
  if (verify === null) return { proved: false, origin, kind: 'cannot-check', why: 'no-verifier' }
  const key = parseP256PublicKey(publicKeySpki)
  if (key === null) return { proved: false, origin, kind: 'unusable-key' }
  const answer = await askHubForProof(origin, { fetch, nonces })
  if (!answer.answered) return notAnswered(origin, answer)
  const { asked, body } = answer
  const verdict = await checkHubProof({ asked, key, body }, { takeNonce: (nonce) => nonces.take(nonce), verify, wallNow })
  if (!verdict.ok) return notProved(origin, verdict)
  return { proved: true, origin: asked.origin, keyId: verdict.keyId, via: verdict.via, clockAheadMs: verdict.clockAheadMs }
}
