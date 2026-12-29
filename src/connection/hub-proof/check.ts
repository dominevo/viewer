/**
 * Is this answer the proof of the hub whose key the app keeps, for the address the app dialled and the nonce it sent?
 *
 * One half of `prove-hub.ts`, for that file only. The answer repeats neither the origin nor the nonce: the signed text is made from what WE sent.
 */
import { base64UrlToBytes } from './base64url-decode.js'
import type { Es256Input, Es256Verdict, Es256Verifier, P256PublicKey } from './es256.js'
import { hubOrigin } from './origin.js'
import { withTimeLimit } from './time-limit.js'
import { wayInFits } from './way-in.js'
import { HubProofSchema, hubProofText, type HubProofVia } from './wire.js'

/** Characters. A proof has about 200. */
export const MAX_PROOF_LENGTH = 2_048
/** For the signature alone: a phone needs a few milliseconds. */
export const CHECK_TIME_LIMIT_MS = 3_000

/** What the app sent. */
export interface HubProofAsked {
  readonly origin: string
  readonly nonce: string
}

export interface HubProofCheckInput {
  readonly asked: HubProofAsked
  readonly key: P256PublicKey
  readonly body: string
}

export interface HubProofCheckDeps {
  /** `HubNonces.take`: was it still awaited? */
  readonly takeNonce: (nonce: string) => boolean
  readonly verify: Es256Verifier
  /** Milliseconds since 1970 on the clock of this device. */
  readonly wallNow: () => number
}

/** `clockAheadMs`: the hub's clock minus ours. For a log line; it never decides. Known only once it was signed. */
export type HubProofVerdict =
  | { readonly ok: true; readonly keyId: string; readonly via: HubProofVia; readonly clockAheadMs: number }
  /** `nonce`: nobody waits for it any more. `format`: no proof of this version. `signature`: not by this key, or not over what we sent. */
  | { readonly ok: false; readonly reason: 'nonce' | 'origin' | 'format' | 'signature' }
  /** The hub signed it, but was not reached the way this address is reached. */
  | { readonly ok: false; readonly reason: 'way-in'; readonly via: HubProofVia; readonly clockAheadMs: number }
  /** The next two say nothing about the hub, and are no proof. */
  | { readonly ok: false; readonly reason: 'unusable-key' }
  | { readonly ok: false; readonly reason: 'cannot-check'; readonly why: 'failed' | 'timeout' }

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The signed text is ASCII. */
const asciiBytes = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0))

function isCanonical(origin: string): boolean {
  const result = hubOrigin(origin)
  return result.ok && result.origin === origin
}

async function judge(verify: Es256Verifier, input: Es256Input): Promise<Es256Verdict | 'failed' | 'timeout'> {
  try {
    return await withTimeLimit<Es256Verdict | 'timeout'>(CHECK_TIME_LIMIT_MS, 'timeout', () => verify(input))
  } catch {
    return 'failed'
  }
}

export async function checkHubProof(input: HubProofCheckInput, deps: HubProofCheckDeps): Promise<HubProofVerdict> {
  const { asked, key, body } = input
  // First of all, so that one nonce serves one answer, whatever that answer is.
  if (!deps.takeNonce(asked.nonce)) return { ok: false, reason: 'nonce' }
  if (!isCanonical(asked.origin)) return { ok: false, reason: 'origin' }
  const parsed = body.length > MAX_PROOF_LENGTH ? null : HubProofSchema.safeParse(parseJson(body))
  const signature = parsed?.success === true ? base64UrlToBytes(parsed.data.sig) : null
  if (parsed?.success !== true || signature === null) return { ok: false, reason: 'format' }
  const { keyId, ts, via } = parsed.data
  const message = asciiBytes(hubProofText({ ...asked, keyId, ts, via }))
  const verdict = await judge(deps.verify, { publicKey: key, message, signature })
  if (verdict === 'failed' || verdict === 'timeout') return { ok: false, reason: 'cannot-check', why: verdict }
  if (verdict === 'unusable-key') return { ok: false, reason: 'unusable-key' }
  if (verdict !== 'valid') return { ok: false, reason: 'signature' }
  const clockAheadMs = ts - deps.wallNow()
  if (!wayInFits(asked.origin, via)) return { ok: false, reason: 'way-in', via, clockAheadMs }
  return { ok: true, keyId, via, clockAheadMs }
}
