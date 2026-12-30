/**
 * The pass of an answered call, got by the signed-in app and handed to native (planning#1756): a phone that cannot ask
 * the hub itself (over http; Android always) has no other way to the sound. Native does not say whether it needs one,
 * so every call with native sound is served; a native side that has its own only takes the newer token.
 *
 * The address is the one the app is connected on. For an http address the hub's proof is checked before asking and
 * again before handing over: without it nothing is handed.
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

export interface CallPassKeeping {
  readonly port: CallPassPort
  /** The address the app is connected to `serverId` on; null while it is not (a switch still connecting, signed out). */
  address(serverId: string | null): string | null
  /** Has the hub proved itself at this http address. */
  proved(address: string, serverId: string | null): Promise<boolean>
  hand(callId: string, address: string, token: string, deviceId: number): Promise<string | null>
  now(): number
  sleep(ms: number): Promise<void>
  warn(message: string, detail: Readonly<Record<string, unknown>>): void
}

export const PASS_RETRY_MS = 750
export const PASS_RENEW_BEFORE_MS = 60_000
const PASS_RENEW_MIN_MS = 5_000

interface KeptCall {
  readonly callId: string
  readonly deviceId: number
  readonly serverId: string | null
}

/** Runs for as long as the call: the returned function ends it, and nothing is handed after that. */
export function keepCallPass(call: KeptCall, ports: CallPassKeeping): () => void {
  let isOver = false
  const tags = { deviceId: call.deviceId }
  const trusted = async (address: string): Promise<boolean> =>
    address.startsWith('https:') || (await ports.proved(address, call.serverId))

  /** How long until the next turn; null: there is no next. */
  const turn = async (): Promise<number | null> => {
    const address = ports.address(call.serverId)
    if (address === null) return PASS_RETRY_MS
    if (!(await trusted(address))) {
      ports.warn('call pass: the hub has not proved itself at its http address, nothing is handed', { tags })
      return null
    }
    if (isOver) return null
    const answer = await ports.port.ask({ callId: call.callId, serverId: call.serverId })
    if (answer.status === 'unreachable') return PASS_RETRY_MS
    if (answer.status === 'not-supported') {
      ports.warn('call pass: this cannot be asked of the hub', { tags })
      return null
    }
    if (answer.status === 'refused') {
      ports.warn('call pass: refused', { tags, reason: answer.reason })
      return answer.reason === 'unavailable' ? PASS_RETRY_MS : null
    }
    if (!(await trusted(address)) || isOver) return null
    const refusal = await ports.hand(call.callId, address, answer.token, answer.deviceId)
    if (refusal !== null) {
      ports.warn('call pass: not taken', { tags, reason: refusal })
      return null
    }
    return Math.max(answer.expiresAt - ports.now() - PASS_RENEW_BEFORE_MS, PASS_RENEW_MIN_MS)
  }

  void (async () => {
    while (!isOver) {
      const next = await turn()
      if (next === null) return
      await ports.sleep(next)
    }
  })().catch((e: unknown) => ports.warn('call pass: failed', { tags, error: e instanceof Error ? e.message : String(e) }))

  return () => {
    isOver = true
  }
}
