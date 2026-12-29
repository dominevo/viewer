/**
 * live-open-report — what the player page tells its host about a live open (planning#1652).
 *
 * `{ type: 'liveOpen', step, deviceId, pageMs, … }`, posted by `embed/src/embed/live-open-reporter.ts`:
 *
 *  - `ready`     the page's player is up and WILL report the drawn picture. A page that never says it is an older one.
 *  - `connected` the peer connection is up (ICE and DTLS).
 *  - `path`      the selected candidate pair, as types only. Said again for a connection made after the picture, when
 *                no opening is there to take it: it is for `live:timeline`.
 *  - `transport` what carries the picture from here, and why, when it is not the media connection. Only said by a page
 *                that was offered that one.
 *  - `trouble`   an attempt on the media connection failed before the picture. The page makes the next one itself.
 *  - `drawn`     the first picture was presented.
 *
 * `pageMs` is a DURATION, the milliseconds since the page's own navigation began. It is never a wall clock: the host
 * places it on its own clock (`live-open.ts`).
 *
 * Everything is parsed against closed lists, so an address, a URL or a token has no way through.
 */

export const LIVE_OPEN_MESSAGE = 'liveOpen'

const STEPS = ['ready', 'connected', 'path', 'transport', 'trouble', 'drawn'] as const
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

/** `media`: the hub's own media connection (`@dominevo/ui-library/media-player`). */
const TRANSPORTS = ['media', 'webrtc'] as const
export type LiveTransportKind = (typeof TRANSPORTS)[number]

/** Why a page that was offered the media connection is on WebRTC: what it cannot do, never what went wrong. */
const FALLBACKS = [
  'no-media-source',
  'insecure-address',
  'sound',
  'talk',
  'picture-in-picture',
  'command',
  'automatic-quality',
] as const
export type LiveFallback = (typeof FALLBACKS)[number]

/** What went wrong on the media connection. The view stays there. */
const FAILURES = [
  'ticket-late',
  'ticket-refused',
  'switched-off',
  'no-connection',
  'connection-lost',
  'no-picture',
  'frozen',
  'buffer-error',
  'no-source',
  'busy',
  'refused',
] as const
export type LiveFailure = (typeof FAILURES)[number]

const CODECS = ['h264', 'h265'] as const
/** `as-is`: the camera's own picture. `lower-stream`: a smaller one of the camera's, which this device can play.
 *  `converted`: the hub makes another one for this device. */
const CODEC_PATHS = ['as-is', 'lower-stream', 'converted'] as const
/** Why it is smaller than asked. */
const REDUCTIONS = ['detection-busy', 'conversion-starting', 'conversion-failed'] as const
const CARRIERS = ['websocket', 'datachannel'] as const
/** What the first picture was taken from. */
const ATTACHED_TO = ['current-gop', 'next-keyframe', 'recorded', 'clip'] as const
const WAITED_FOR = ['waking', 'converting'] as const
const MEDIA_SOURCES = ['managed', 'plain'] as const

/** How the drawn picture came. Everything but the codec is `null` on WebRTC, which cannot say it. */
export interface DrawnHow {
  readonly codec: (typeof CODECS)[number] | null
  readonly codecPath: (typeof CODEC_PATHS)[number] | null
  readonly reduced: (typeof REDUCTIONS)[number] | null
  readonly carrier: (typeof CARRIERS)[number] | null
  /** The connection was open before the camera was asked for. */
  readonly warmConnection: boolean | null
  readonly attach: (typeof ATTACHED_TO)[number] | null
  /** The camera slept, or the hub had to start a conversion. */
  readonly waitedFor: (typeof WAITED_FOR)[number] | null
  readonly mediaSource: (typeof MEDIA_SOURCES)[number] | null
  /** A data channel made for this opening, from the start of its set-up: the offer was ready, the hub's answer came, it
   *  was open. */
  readonly channelOfferMs: number | null
  readonly channelAnswerMs: number | null
  readonly channelOpenMs: number | null
}

export const NOTHING_KNOWN: DrawnHow = {
  codec: null,
  codecPath: null,
  reduced: null,
  carrier: null,
  warmConnection: null,
  attach: null,
  waitedFor: null,
  mediaSource: null,
  channelOfferMs: null,
  channelAnswerMs: null,
  channelOpenMs: null,
}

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
  | (ReportBase & {
      readonly step: 'transport'
      readonly transport: LiveTransportKind
      readonly fallback: LiveFallback | null
    })
  | (ReportBase & { readonly step: 'trouble'; readonly failure: LiveFailure })
  | (ReportBase & {
      readonly step: 'drawn'
      readonly signal: DrawnSignal
      readonly served: LiveProfile | null
      /** Absent from a page older than this field. */
      readonly how?: DrawnHow
    })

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

const msOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

/** Each field on its own: a word this build does not know is unknown, and loses no other. */
export function drawnHowOf(value: unknown): DrawnHow | null {
  if (typeof value !== 'object' || value === null) return null
  const field = (name: keyof DrawnHow): unknown => Reflect.get(value, name)
  const warm = field('warmConnection')
  return {
    codec: oneOf(CODECS, field('codec')),
    codecPath: oneOf(CODEC_PATHS, field('codecPath')),
    reduced: oneOf(REDUCTIONS, field('reduced')),
    carrier: oneOf(CARRIERS, field('carrier')),
    warmConnection: typeof warm === 'boolean' ? warm : null,
    attach: oneOf(ATTACHED_TO, field('attach')),
    waitedFor: oneOf(WAITED_FOR, field('waitedFor')),
    mediaSource: oneOf(MEDIA_SOURCES, field('mediaSource')),
    channelOfferMs: msOf(field('channelOfferMs')),
    channelAnswerMs: msOf(field('channelAnswerMs')),
    channelOpenMs: msOf(field('channelOpenMs')),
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
  if (step === 'transport') {
    const transport = oneOf(TRANSPORTS, field('transport'))
    return transport === null ? null : { ...base, step, transport, fallback: oneOf(FALLBACKS, field('fallback')) }
  }
  if (step === 'trouble') {
    const failure = oneOf(FAILURES, field('failure'))
    return failure === null ? null : { ...base, step, failure }
  }
  if (step === 'drawn') {
    const signal = oneOf(DRAWN_SIGNALS, field('signal'))
    if (signal === null) return null
    const how = drawnHowOf(field('how'))
    return { ...base, step, signal, served: liveProfileOf(field('served')), ...(how === null ? {} : { how }) }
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
