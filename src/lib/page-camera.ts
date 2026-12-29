/**
 * page-camera — which camera a player page is on, and how its host changes it (planning#1368).
 *
 * A page can be loaded before anyone has chosen a camera: it waits, and holds nothing of one. The host then says
 * `takeCamera` (also to change camera: the page gives the old one back first) or `giveBackCamera`.
 *
 * ## The answer is a border
 *
 * Every command carries a `request` the host makes up, and the page answers each with one `pageCamera` message naming
 * it. The page posts that answer after the last message of the old camera and before the first of the new one. So once a
 * host has asked, whatever arrives before the answer to its NEWEST request belongs to what was there before, also when
 * it is about the same camera; an answer to an older request is late and says nothing about now.
 *
 * ## What stays, and what the host must do
 *
 * A waiting page keeps its hub connection and the access token, so that the next camera starts on an open socket.
 * Giving the camera back is therefore not a sign-out: on logout, or when the server is removed, the host UNLOADS the
 * page.
 *
 * The page answers for its own messages only. A script the host injects posts past the border above: what such a script
 * says late is the host's to drop, by ending its own pending request when it gives the camera back. That leaves the
 * answer of `PIP_REQUEST_SCRIPT` where it comes from a promise; the page silences what the old camera's video itself
 * says about picture in picture.
 *
 * ## Older pages
 *
 * A page that can wait says so with the `waiting` capability, on its `state` messages and on `pageCamera`. Loaded with
 * {@link WAITING_PAGE_CONFIG}, it answers with `pageCamera` and no request; an older one reports a configuration error,
 * without the capability. The commands do nothing on an older page and get no answer.
 */
import type { EmbedConfig } from '../live/embed-player-config.js'

/** The page capability: it can be loaded without a camera, take one and give it back. */
export const PAGE_CAP_WAITING = 'waiting'

export const PAGE_CAMERA_MESSAGE = 'pageCamera'

/** The configuration of a page that is loaded before a camera is chosen. */
export const WAITING_PAGE_CONFIG = { waiting: true } as const

export interface TakeCamera {
  /** Names this command; the answer repeats it. */
  readonly request: string
  /** What the page would have been loaded with. */
  readonly config: EmbedConfig
  /** The surface the picture is drawn in, when the host knows it better than the page's window does. */
  readonly box?: { readonly w: number; readonly h: number }
}

export interface GiveBackCamera {
  readonly request: string
}

export type PageCameraCommand =
  | { readonly kind: 'takeCamera'; readonly value: TakeCamera }
  | { readonly kind: 'giveBackCamera'; readonly value: GiveBackCamera }

export interface PageCameraReport {
  readonly type: typeof PAGE_CAMERA_MESSAGE
  /** The command this answers; `null` when the page says it by itself, loaded without a camera. */
  readonly request: string | null
  /** The camera the page is on; `null` when it waits. */
  readonly deviceId: number | null
  /** Why a `takeCamera` was not carried out. The page then waits. */
  readonly refused?: string
  readonly caps: readonly string[]
}

/** The command as the script the native host injects. */
export function pageCameraScript(command: PageCameraCommand): string {
  const call = `window.__dominevoEmbedPage.${command.kind}`
  return `window.__dominevoEmbedPage&&${call}&&${call}(${JSON.stringify(command.value)}); true;`
}

/** Validate an already-parsed page message (web `postMessage`); `null` for anything else. */
export function coercePageCameraReport(data: unknown): PageCameraReport | null {
  if (typeof data !== 'object' || data === null) return null
  const field = (name: string): unknown => Reflect.get(data, name)
  if (field('type') !== PAGE_CAMERA_MESSAGE) return null
  const request = field('request')
  const deviceId = field('deviceId')
  const refused = field('refused')
  const caps = field('caps')
  if (request !== null && typeof request !== 'string') return null
  if (deviceId !== null && typeof deviceId !== 'number') return null
  return {
    type: PAGE_CAMERA_MESSAGE,
    request,
    deviceId,
    ...(typeof refused === 'string' ? { refused } : {}),
    caps: Array.isArray(caps) ? caps.filter((cap): cap is string => typeof cap === 'string') : [],
  }
}

/** The same validator for the native host's JSON string form. */
export function parsePageCameraReport(raw: string): PageCameraReport | null {
  if (!raw.includes(`"${PAGE_CAMERA_MESSAGE}"`)) return null
  try {
    return coercePageCameraReport(JSON.parse(raw))
  } catch {
    return null
  }
}
