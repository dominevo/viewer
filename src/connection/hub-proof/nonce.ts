/**
 * The nonces of the requests that still wait for a proof: one per request, good for one answer, for a few seconds.
 */
import { bytesToBase64Url } from '../../device-cert/base64url.js'

const NONCE_BYTES = 32
/** Longer than the time limit of the request (`request.ts`), so a slow answer is a timeout and not a lost nonce. */
export const HUB_NONCE_LIFE_MS = 8_000

export interface HubNonceSources {
  /** The secure random source of the system. */
  randomBytes(length: number): Uint8Array
  /** Milliseconds of a clock that only goes forward and that nobody can set. */
  monotonicNow(): number
}

export interface HubNonces {
  issue(): string
  /** Was this nonce still awaited? It is not any more, whatever the answer is. */
  take(nonce: string): boolean
  waiting(): number
}

export function createHubNonces(sources: HubNonceSources): HubNonces {
  /** Nonce to the moment it is dropped. */
  const deadlines = new Map<string, number>()

  const dropExpired = (now: number): void => {
    for (const [nonce, deadline] of deadlines) if (now >= deadline) deadlines.delete(nonce)
  }

  return {
    issue: () => {
      const now = sources.monotonicNow()
      dropExpired(now)
      const bytes = sources.randomBytes(NONCE_BYTES)
      const nonce = bytesToBase64Url(bytes)
      if (bytes.length !== NONCE_BYTES || deadlines.has(nonce)) throw new Error('The random source does not work')
      deadlines.set(nonce, now + HUB_NONCE_LIFE_MS)
      return nonce
    },
    take: (nonce) => {
      dropExpired(sources.monotonicNow())
      return deadlines.delete(nonce)
    },
    waiting: () => deadlines.size,
  }
}
