/**
 * The phone half of pairing the Apple Watch with its own hub credential (planning#1282, watch v1 step S1).
 *
 * The phone mints a single-use grant with its own session (`personalDeviceApp.createWatchPairing`), queues it for the
 * watch over WatchConnectivity and waits for the watch to say how redeeming went. The grant is the only credential
 * that crosses and it is never logged. When the grant cannot reach the watch the pairing is cancelled.
 */
import { domainCodeOf } from '../notifications/registration/hub-push-calls.js'

export type PairingFailure =
  | 'no-hub'
  | 'not-registered'
  | 'not-a-session'
  | 'too-many'
  | 'no-watch'
  | 'undelivered'
  | 'invalid'
  | 'expired'
  | 'unreachable'
  | 'failed'

export type PairingStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'working' }
  | { readonly kind: 'paired' }
  | { readonly kind: 'failed'; readonly reason: PairingFailure }

/** What the watch sent back about one pairing. */
export type PairingEvent =
  | { readonly kind: 'result'; readonly pairingId: string; readonly outcome: string }
  | { readonly kind: 'undelivered'; readonly pairingId: string }

/** The most hub addresses the watch is handed. */
const MAX_HUBS = 4

/** Events kept for a `wait` that has not started yet; an older one belongs to a pairing nobody waits on. */
const MAX_UNCLAIMED_EVENTS = 4

/** Reads what crossed WatchConnectivity as untrusted input: anything but a pairing event is null. */
export function parsePairingEvent(body: unknown): PairingEvent | null {
  if (typeof body !== 'object' || body === null) return null
  const kind: unknown = Reflect.get(body, 'kind')
  const pairingId: unknown = Reflect.get(body, 'pairingId')
  if (typeof pairingId !== 'string' || pairingId === '') return null
  if (kind === 'watch-pair-undelivered') return { kind: 'undelivered', pairingId }
  const outcome: unknown = Reflect.get(body, 'outcome')
  if (kind === 'watch-pair-result' && typeof outcome === 'string') return { kind: 'result', pairingId, outcome }
  return null
}

/** The watch's outcome name as a status. A refused grant is one that expired, was spent or was cancelled. */
export function statusOfOutcome(outcome: string): PairingStatus {
  if (outcome === 'paired') return { kind: 'paired' }
  if (outcome === 'invalid') return { kind: 'failed', reason: 'expired' }
  if (outcome === 'unreachable') return { kind: 'failed', reason: 'unreachable' }
  return { kind: 'failed', reason: 'failed' }
}

/** A refused `createWatchPairing` as a reason the person can act on. */
export function failureOfCreateError(error: unknown): PairingFailure {
  switch (domainCodeOf(error)) {
    case 'personal-device.not-a-session':
      return 'not-a-session'
    case 'personal-device.too-many-pairings':
      return 'too-many'
    case 'personal-device.not-found':
    case 'personal-device.not-owner':
    case 'personal-device.not-a-phone':
    case 'personal-device.installation-mismatch':
      return 'not-registered'
    default:
      return 'failed'
  }
}

/** `scheme://host[:port]` of each http(s) address, the connected one first, no duplicates. */
export function hubAddresses(addresses: readonly (string | null | undefined)[]): string[] {
  const bases: string[] = []
  for (const address of addresses) {
    if (address === null || address === undefined) continue
    try {
      const parsed = new URL(address)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue
      if (!bases.includes(parsed.origin)) bases.push(parsed.origin)
    } catch {
      // not an address
    }
  }
  return bases.slice(0, MAX_HUBS)
}

export interface CreatedPairing {
  readonly pairingId: string
  readonly grant: string
  readonly expiresAt: number
}

/** The hub's answer, checked at the boundary. */
export function parseCreatedPairing(value: unknown): CreatedPairing | null {
  if (typeof value !== 'object' || value === null) return null
  const pairingId: unknown = Reflect.get(value, 'pairingId')
  const grant: unknown = Reflect.get(value, 'grant')
  const expiresAt: unknown = Reflect.get(value, 'expiresAt')
  if (typeof pairingId !== 'string' || pairingId === '' || typeof grant !== 'string' || grant === '') return null
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null
  return { pairingId, grant, expiresAt }
}

export interface PairingDeps {
  /** This phone's own personal-device id and installation id, or null while it is not registered at the hub. */
  readonly identity: () => Promise<{ readonly deviceId: number; readonly installationId: string } | null>
  readonly hubs: () => readonly string[]
  /** This phone's id of the hub being paired; the watch keeps it on the record so the phone can later name that hub. */
  readonly hubKey: string
  readonly create: (input: { deviceId: number; installationId: string }) => Promise<CreatedPairing>
  readonly cancel: (pairingId: string) => Promise<void>
  /** Queues the grant for the watch; false when no watch can receive it. */
  readonly send: (handover: { pairingId: string; grant: string; hubs: readonly string[]; hubKey: string }) => Promise<boolean>
  /** Resolves with the watch's word about this pairing, or `null` once `untilMs` passes. */
  readonly awaitEvent: (pairingId: string, untilMs: number) => Promise<PairingEvent | null>
  readonly now: () => number
  /** Failures worth a line in the log; never carries the grant. */
  readonly warn: (message: string) => void
}

/** One pairing, start to end. Always resolves; a grant that cannot be used is cancelled before it does. */
export async function runWatchPairing(deps: PairingDeps): Promise<PairingStatus> {
  const hubs = deps.hubs()
  if (hubs.length === 0) return { kind: 'failed', reason: 'no-hub' }
  const identity = await deps.identity()
  if (identity === null) return { kind: 'failed', reason: 'not-registered' }

  let created: CreatedPairing
  try {
    created = await deps.create(identity)
  } catch (error: unknown) {
    const reason = failureOfCreateError(error)
    deps.warn(`create pairing refused: ${reason}`)
    return { kind: 'failed', reason }
  }

  const cancel = async (): Promise<void> => {
    try {
      await deps.cancel(created.pairingId)
    } catch {
      deps.warn('cancel pairing failed')
    }
  }

  let delivered = false
  try {
    delivered = await deps.send({ pairingId: created.pairingId, grant: created.grant, hubs, hubKey: deps.hubKey })
  } catch {
    deps.warn('send pairing to the watch threw')
    delivered = false
  }
  if (!delivered) {
    await cancel()
    return { kind: 'failed', reason: 'no-watch' }
  }

  const event = await deps.awaitEvent(created.pairingId, created.expiresAt)
  if (event === null) {
    await cancel()
    return { kind: 'failed', reason: 'expired' }
  }
  if (event.kind === 'undelivered') {
    await cancel()
    return { kind: 'failed', reason: 'undelivered' }
  }
  // A grant the hub refused as `invalid` is already spent or gone; every other way of not ending paired leaves a live
  // grant behind (watch unreachable, hub answered badly), and it is cancelled so it cannot be redeemed later.
  const status = statusOfOutcome(event.outcome)
  if (status.kind !== 'paired' && event.outcome !== 'invalid') await cancel()
  return status
}

export interface PairingEvents {
  readonly push: (event: PairingEvent) => void
  readonly wait: (pairingId: string, untilMs: number) => Promise<PairingEvent | null>
}

/**
 * Meets the watch's word with the one waiting for it, whichever comes first: an event that arrives before `wait` is
 * kept for it. `wait` ends with `null` at `untilMs`.
 */
export function createPairingEvents(now: () => number = Date.now): PairingEvents {
  const seen = new Map<string, PairingEvent>()
  const waiting = new Map<string, (event: PairingEvent | null) => void>()
  return {
    push(event) {
      const waiter = waiting.get(event.pairingId)
      if (waiter === undefined) {
        seen.set(event.pairingId, event)
        for (const stale of [...seen.keys()].slice(0, Math.max(0, seen.size - MAX_UNCLAIMED_EVENTS))) seen.delete(stale)
        return
      }
      waiting.delete(event.pairingId)
      waiter(event)
    },
    wait(pairingId, untilMs) {
      const early = seen.get(pairingId)
      if (early !== undefined) {
        seen.delete(pairingId)
        return Promise.resolve(early)
      }
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          waiting.delete(pairingId)
          resolve(null)
        }, Math.max(0, untilMs - now()))
        waiting.set(pairingId, (event) => {
          clearTimeout(timer)
          resolve(event)
        })
      })
    },
  }
}
