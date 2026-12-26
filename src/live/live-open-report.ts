/**
 * live-open-report — what the player page tells its host about a live open (planning#1652).
 *
 * `{ type: 'liveOpen', step, deviceId, pageMs, … }`, posted by `embed/src/embed/live-open-reporter.ts`:
 *
 *  - `ready`     the page's player is up and WILL report the drawn picture. A page that never says it is an older one.
 *  - `connected` the peer connection is up (ICE and DTLS).
 *  - `path`      the selected candidate pair, as types only. Said again for a connection made after the picture, when
 *                no opening is there to take it: it is for `live:timeline`.
 *  - `drawn`     the first picture was presented.
 *
 * `pageMs` is a DURATION, the milliseconds since the page's own navigation began. It is never a wall clock: the host
 * places it on its own clock (`live-open.ts`).
 *
 * Everything is parsed against closed lists, so an address, a URL or a token has no way through.
 */

export const LIVE_OPEN_MESSAGE = 'liveOpen'

const STEPS = ['ready', 'connected', 'path', 'drawn'] as const
export type LiveOpenStep = (typeof STEPS)[number]

const CANDIDATE_TYPES = ['host', 'srflx', 'prflx', 'relay'] as const
export type CandidateType = (typeof CANDIDATE_TYPES)[number]

const PROTOCOLS = ['udp', 'tcp'] as const
export type CandidateProtocol = (typeof PROTOCOLS)[number]

const PROFILES = ['high', 'mid', 'low'] as const
export type LiveProfile = (typeof PROFILES)[number]

/** `frame`: a frame was composited. `playing`: the page has no frame callback, its video reported playing with a size. */
const DRAWN_SIGNALS = ['frame', 'playing'] as const
export type DrawnSignal = (typeof DRAWN_SIGNALS)[number]

export interface IcePath {
  readonly local: CandidateType | null
  readonly remote: CandidateType | null
  readonly protocol: CandidateProtocol | null
}

interface ReportBase {
  readonly type: typeof LIVE_OPEN_MESSAGE
  readonly deviceId: number
  readonly pageMs: number
}

export type LiveOpenReport =
  | (ReportBase & { readonly step: 'ready' | 'connected' })
  | (ReportBase & { readonly step: 'path'; readonly ice: IcePath })
  | (ReportBase & { readonly step: 'drawn'; readonly signal: DrawnSignal; readonly served: LiveProfile | null })

/** `value` when it is one of the words this build knows, else `null`. */
export function oneOf<T extends string>(known: readonly T[], value: unknown): T | null {
  return known.find((candidate) => candidate === value) ?? null
}

/** A stream profile by name; anything else is unknown, never passed through. */
export function liveProfileOf(value: unknown): LiveProfile | null {
  return oneOf(PROFILES, value)
}

export function icePathOf(local: unknown, remote: unknown, protocol: unknown): IcePath {
  return {
    local: oneOf(CANDIDATE_TYPES, local),
    remote: oneOf(CANDIDATE_TYPES, remote),
    protocol: oneOf(PROTOCOLS, protocol),
  }
}

/** Validate an already-parsed page message (web `postMessage`); `null` for anything that is not a report. */
export function coerceLiveOpenReport(data: unknown): LiveOpenReport | null {
  if (typeof data !== 'object' || data === null) return null
  const field = (name: string): unknown => Reflect.get(data, name)
  if (field('type') !== LIVE_OPEN_MESSAGE) return null
  const step: LiveOpenStep | null = oneOf(STEPS, field('step'))
  const deviceId = field('deviceId')
  const pageMs = field('pageMs')
  if (step === null || typeof deviceId !== 'number' || typeof pageMs !== 'number' || !Number.isFinite(pageMs)) return null
  const base: ReportBase = { type: LIVE_OPEN_MESSAGE, deviceId, pageMs }
  if (step === 'path') {
    const ice = field('ice')
    const part = (name: string): unknown => (typeof ice === 'object' && ice !== null ? Reflect.get(ice, name) : undefined)
    return { ...base, step, ice: icePathOf(part('local'), part('remote'), part('protocol')) }
  }
  if (step === 'drawn') {
    const signal = oneOf(DRAWN_SIGNALS, field('signal'))
    return signal === null ? null : { ...base, step, signal, served: liveProfileOf(field('served')) }
  }
  return { ...base, step }
}

/** The same validator for the native host's JSON string form. */
export function parseLiveOpenReport(raw: string): LiveOpenReport | null {
  if (!raw.includes(`"${LIVE_OPEN_MESSAGE}"`)) return null
  try {
    return coerceLiveOpenReport(JSON.parse(raw))
  } catch {
    return null
  }
}
