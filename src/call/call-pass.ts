/**
 * The pass of an answered call, got by the signed-in app and handed to native (planning#1756). Native asks the hub for
 * its own pass and renews it; it says `needsPass` when that cannot serve, and only then is one asked for here.
 *
 * The rule: a pass is asked over the app's own signed-in connection and handed for THAT address alone, which carries
 * the session already. The address is read again after the answer: connected elsewhere, the pass is dropped and asked
 * anew, as it is when another person signed in meanwhile. Over http, a kept hub key whose proof fails means nothing is asked and nothing handed; with no key kept, the
 * address of the live connection is allowed, and no other (never the pass's `hubBase`).
 */

export type CallPassAnswer =
  | {
      readonly status: 'ok'
      /** The camera. */
      readonly deviceId: number
      readonly talk: boolean
      readonly token: string
      /** Epoch ms. */
      readonly expiresAt: number
      readonly hubBase?: string
    }
  | { readonly status: 'refused'; readonly reason: 'unknown' | 'no-access' | 'camera-gone' | 'camera-disabled' | 'unavailable' }
  /** The hub has no such method: an older one. */
  | { readonly status: 'not-supported' }
  | { readonly status: 'unreachable' }

/** Asking never answers the call. */
export interface CallPassPort {
  ask(input: { readonly callId: string; readonly serverId: string | null }): Promise<CallPassAnswer>
}

/** `no-key`: no key of this hub is kept, so nothing could be proved. */
export type HubProofWord = 'proved' | 'no-key' | 'failed'

export interface CallPassKeeping {
  readonly port: CallPassPort
  /** The address the app is connected to `serverId` on; null while it is not (a switch still connecting, signed out). */
  address(serverId: string | null): string | null
  /** Which person is signed in: another number is another person. */
  person(): number
  /** Asked for an http address only. */
  proof(address: string, serverId: string | null): Promise<HubProofWord>
  hand(callId: string, address: string, token: string, deviceId: number, livesMs: number): Promise<string | null>
  now(): number
  sleep(ms: number): Promise<void>
  warn(message: string, detail: Readonly<Record<string, unknown>>): void
  /** The hub cannot give a call pass at all. */
  notSupported(): void
}

export const PASS_RETRY_MS = 750
/** So many times is a pass asked for one need: about the time native waits for one. */
export const PASS_TRIES = 10
/** The longest a pass is believed to be good. */
const PASS_LIVES_MAX_MS = 60 * 60_000

interface KeptCall {
  readonly callId: string
  readonly deviceId: number
  readonly serverId: string | null
}

export interface CallPassKeeper {
  /** Native's `needsPass`, as often as it is heard. */
  need(needsPass: boolean): void
  /** The call is over: nothing is asked or handed after this. */
  stop(): void
}

/** What one try says: ask again after a wait or at once, or leave this need, or the whole call. */
type Next = 'later' | 'now' | 'done' | 'give-up'

export function keepCallPass(call: KeptCall, ports: CallPassKeeping): CallPassKeeper {
  let isOver = false
  let isWanted = false
  let isAsking = false
  let isGivenUp = false
  let tries = 0
  let needs = 0
  const tags = { deviceId: call.deviceId }
  const isLive = (): boolean => isWanted && !isOver && !isGivenUp
  const trusted = async (address: string): Promise<boolean> => {
    if (address.startsWith('https:') || (await ports.proof(address, call.serverId)) !== 'failed') return true
    ports.warn('call pass: the hub did not prove itself at its http address, nothing is handed', { tags })
    return false
  }

  const attempt = async (address: string): Promise<Next> => {
    if (!(await trusted(address))) return 'done'
    if (!isLive()) return 'done'
    const asker = ports.person()
    const answer = await ports.port.ask({ callId: call.callId, serverId: call.serverId })
    if (!isLive()) return 'done'
    if (answer.status === 'unreachable') return 'later'
    if (answer.status === 'not-supported') {
      ports.warn('call pass: this cannot be asked of the hub', { tags })
      ports.notSupported()
      return 'give-up'
    }
    if (answer.status === 'refused') {
      ports.warn('call pass: refused', { tags, reason: answer.reason })
      return answer.reason === 'unavailable' ? 'later' : 'give-up'
    }
    if (ports.address(call.serverId) !== address || ports.person() !== asker) return 'now'
    if (!(await trusted(address)) || !isLive()) return 'done'
    const livesMs = answer.expiresAt - ports.now()
    if (!Number.isInteger(answer.expiresAt) || livesMs <= 0) {
      ports.warn('call pass: it came with an end that cannot be used', { tags })
      return 'later'
    }
    const handedFor = needs
    const refusal = await ports.hand(call.callId, address, answer.token, answer.deviceId, Math.min(livesMs, PASS_LIVES_MAX_MS))
    // Needed anew while handing: what was handed does not answer that need.
    if (refusal === null) return needs === handedFor ? 'done' : 'now'
    ports.warn('call pass: not taken', { tags, reason: refusal })
    return 'give-up'
  }

  const ask = async (): Promise<void> => {
    while (isLive() && tries < PASS_TRIES) {
      const address = ports.address(call.serverId)
      // Waiting for the connection is not a try.
      if (address === null) {
        await ports.sleep(PASS_RETRY_MS)
        continue
      }
      tries += 1
      const next = await attempt(address)
      if (next === 'give-up') isGivenUp = true
      if (next === 'done') return
      if (next === 'later' && tries < PASS_TRIES) await ports.sleep(PASS_RETRY_MS)
    }
  }

  return {
    need: (needsPass) => {
      const isNew = needsPass && !isWanted
      isWanted = needsPass
      if (!isNew) return
      tries = 0
      needs += 1
      if (isAsking || isOver || isGivenUp) return
      isAsking = true
      void ask()
        .catch((e: unknown) => ports.warn('call pass: failed', { tags, error: e instanceof Error ? e.message : String(e) }))
        .finally(() => {
          isAsking = false
        })
    },
    stop: () => {
      isOver = true
    },
  }
}
