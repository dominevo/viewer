/**
 * host-picture: the words between a host that draws the live picture itself, under the player page, and that page
 * (planning#1794). The host's words are the events of its view with the camera they are said of; the page says who is to
 * draw, and when its own picture is on the screen. Both sides refuse what they do not know. Pure.
 */

import type { PlayerStateMessage } from './embed-player-messages.js'

/** In the page's configuration: the host draws the live picture. */
export const HOST_PICTURE = 'host'
/** Where the page takes the host's words, while it shows a picture of the host. */
export const HOST_PICTURE_GLOBAL = '__dominevoEmbedPicture'

const DRAWERS = ['host', 'page'] as const
export type PictureDrawer = (typeof DRAWERS)[number]
const INTENTS = ['play', 'glance'] as const
export type PictureIntent = (typeof INTENTS)[number]
const QUALITIES = ['auto', 'high', 'mid', 'low'] as const
export type PictureQuality = (typeof QUALITIES)[number]
const PROFILES = ['high', 'mid', 'low'] as const
export type PictureProfile = (typeof PROFILES)[number]
const STATES = ['connecting', 'waking', 'loading', 'converting', 'playing', 'stalled', 'reconnecting', 'ended'] as const
export type PictureStateWord = (typeof STATES)[number]

/** Who is to draw the live picture from now on, and how the host's own is to be. */
export interface PictureWant {
  readonly type: 'picture.want'
  readonly by: PictureDrawer
  readonly deviceId: number
  /** `play`: a person asked, and a sleeping camera may be woken. */
  readonly intent: PictureIntent
  readonly quality: PictureQuality
  /** Of the host's picture. Always `true` while the page is to draw. */
  readonly muted: boolean
  /** A higher number at each want of one page: the host's words say which one they answer. */
  readonly seq: number
}

/** The page's own picture is on the screen: the host lets go of its own. */
export interface PicturePageShows {
  readonly type: 'picture.pageShows'
  readonly deviceId: number
}

export type PictureMessage = PictureWant | PicturePageShows

export type PictureStateSaid =
  | { readonly type: 'picture.state'; readonly deviceId: number; readonly state: Exclude<PictureStateWord, 'ended'> }
  | { readonly type: 'picture.state'; readonly deviceId: number; readonly state: 'ended'; readonly reason: string }

export interface PictureAspectSaid {
  readonly type: 'picture.aspect'
  readonly deviceId: number
  readonly width: number
  readonly height: number
}

export interface PictureServedSaid {
  readonly type: 'picture.served'
  readonly deviceId: number
  /** A word of a later hub is handed on as it is. */
  readonly served: string | null
  readonly codecPath: string
  readonly reduced: string | null
  readonly profiles: readonly PictureProfile[]
  readonly autoStep: string | null
}

export interface PictureSoundSaid {
  readonly type: 'picture.sound'
  readonly deviceId: number
  readonly on: boolean
  readonly reason: string | null
}

export interface PicturePresentedSaid {
  readonly type: 'picture.presented'
  readonly deviceId: number
  /** When the camera took the picture on the screen, epoch ms. `null`: the hub has not said. */
  readonly momentMs: number | null
  /** The same picture on the stream's own timeline. */
  readonly streamMs: number
  /** The phone's clock when the word left the player. */
  readonly sentAtMs: number
}

export type HostPictureNews =
  | PictureStateSaid
  | PictureAspectSaid
  | PictureServedSaid
  | PictureSoundSaid
  | PicturePresentedSaid

/** A piece of news with the number of the last want the host had when it said it; 0 before any. */
export type HostPictureWord = HostPictureNews & { readonly of: number }

export type HostPictureReport = Pick<PlayerStateMessage, 'state' | 'message' | 'retry' | 'isLong' | 'isWaking'>

/**
 * Another attempt ends the same: what helps is the person's to do. A sleeping camera is here too, for nobody wakes one
 * but a person. Every other end can pass, and is tried again.
 */
const NEVER_BY_ITSELF: ReadonlySet<string> = new Set([
  'not-found', 'scope', 'revoked', 'invalid', 'expired', 'bad-request', 'codec-unsupported', 'command-unsupported',
  'battery-asleep', 'battery-unavailable', 'switched-off', 'old-hub', 'no-way', 'no-media-source', 'insecure-address',
])
/** The camera's own: no other way brings a picture of it, so another live protocol is not offered. */
const OF_THE_CAMERA: ReadonlySet<string> = new Set(['source-lost', 'no-source'])

/** The host's state of its picture as the player state both the page and the app tell. */
export function hostPictureReport(said: PictureStateSaid): HostPictureReport {
  if (said.state === 'playing') return { state: 'playing' }
  if (said.state !== 'ended') {
    return { state: 'connecting', retry: 'page', ...(said.state === 'waking' ? { isWaking: true } : {}) }
  }
  const retry = NEVER_BY_ITSELF.has(said.reason) ? 'never' : 'page'
  const isLong = OF_THE_CAMERA.has(said.reason) ? {} : { isLong: true }
  return { state: 'error', message: said.reason, retry, ...isLong }
}

type Fields = Readonly<Record<string, unknown>>

const isFields = (raw: unknown): raw is Fields => typeof raw === 'object' && raw !== null
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isSize = (value: unknown): value is number => isNumber(value) && value > 0
const isCount = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value >= 0
const isText = (value: unknown): value is string | null => value === null || typeof value === 'string'
const oneOf = <T extends string>(words: readonly T[], value: unknown): T | undefined => words.find((word) => word === value)

function stateOf(deviceId: number, raw: Fields): PictureStateSaid | null {
  const state = oneOf(STATES, raw.state)
  if (state === undefined) return null
  if (state !== 'ended') return { type: 'picture.state', deviceId, state }
  return typeof raw.reason === 'string' ? { type: 'picture.state', deviceId, state, reason: raw.reason } : null
}

function servedOf(deviceId: number, raw: Fields): PictureServedSaid | null {
  const { served, codecPath, reduced, profiles, autoStep } = raw
  if (!isText(served) || typeof codecPath !== 'string' || !isText(reduced) || !isText(autoStep)) return null
  if (!Array.isArray(profiles)) return null
  const known = profiles.flatMap((profile) => oneOf(PROFILES, profile) ?? [])
  if (known.length !== profiles.length) return null
  return { type: 'picture.served', deviceId, served, codecPath, reduced, profiles: known, autoStep }
}

function newsOf(deviceId: number, raw: Fields): HostPictureNews | null {
  switch (raw.type) {
    case 'picture.state':
      return stateOf(deviceId, raw)
    case 'picture.aspect':
      return isSize(raw.width) && isSize(raw.height)
        ? { type: 'picture.aspect', deviceId, width: raw.width, height: raw.height }
        : null
    case 'picture.served':
      return servedOf(deviceId, raw)
    case 'picture.sound':
      return typeof raw.on === 'boolean' && isText(raw.reason)
        ? { type: 'picture.sound', deviceId, on: raw.on, reason: raw.reason }
        : null
    case 'picture.presented': {
      const { momentMs, streamMs, sentAtMs } = raw
      if ((momentMs !== null && !isNumber(momentMs)) || !isNumber(streamMs) || !isNumber(sentAtMs)) return null
      return { type: 'picture.presented', deviceId, momentMs, streamMs, sentAtMs }
    }
    default:
      return null
  }
}

export function parseHostPictureWord(raw: unknown): HostPictureWord | null {
  if (!isFields(raw) || !isCount(raw.deviceId) || !isCount(raw.of)) return null
  const news = newsOf(raw.deviceId, raw)
  return news === null ? null : { ...news, of: raw.of }
}

/** What the host injects to say a word. A page that shows no picture of the host does nothing with it. */
export const hostPictureScript = (word: HostPictureWord): string =>
  `window.${HOST_PICTURE_GLOBAL}&&window.${HOST_PICTURE_GLOBAL}.say(${JSON.stringify(word)}); true;`

function messageOf(raw: unknown): PictureMessage | null {
  if (!isFields(raw) || !isCount(raw.deviceId)) return null
  const { deviceId, muted } = raw
  if (raw.type === 'picture.pageShows') return { type: 'picture.pageShows', deviceId }
  const { seq } = raw
  if (raw.type !== 'picture.want' || typeof muted !== 'boolean' || !isCount(seq)) return null
  const by = oneOf(DRAWERS, raw.by)
  const intent = oneOf(INTENTS, raw.intent)
  const quality = oneOf(QUALITIES, raw.quality)
  if (by === undefined || intent === undefined || quality === undefined) return null
  return { type: 'picture.want', by, deviceId, intent, quality, muted, seq }
}

/** A page's message in the native host's JSON string form; `null` for anything else. */
export function parsePictureMessage(raw: string): PictureMessage | null {
  if (!raw.includes('"picture.')) return null
  try {
    return messageOf(JSON.parse(raw))
  } catch {
    return null
  }
}

/**
 * The moment of the picture on the host's screen at `now`: what it presented last, and the time since it said so, but
 * never more than `boundMs` ahead of that.
 */
export function pictureMomentAt(
  { momentMs, sentAtMs }: Pick<PicturePresentedSaid, 'momentMs' | 'sentAtMs'>,
  now: number,
  boundMs: number,
): number | null {
  return momentMs === null ? null : momentMs + Math.min(boundMs, Math.max(0, now - sentAtMs))
}
