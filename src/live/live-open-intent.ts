/**
 * live-open-intent — the press that asked for a camera, kept until its player mounts (planning#1652).
 *
 * The press and the player are screens apart, so the time of the press waits here. The newest press wins; the player
 * TAKES it, so one press is measured once.
 *
 * A press can be answered without a player: a sleeping camera is held on its poster, a notification names the camera
 * already on screen. Whoever mounts a player for a LATER reason (go live, a seek or a clip on a held camera) drops the
 * waiting press first, or it would be charged for the time in between. What nobody drops, a link behind a login say,
 * goes stale after `LIVE_OPEN_INTENT_TTL_MS`.
 */

export type LiveOpenOrigin =
  | 'list'
  | 'grid'
  /** The play button of a camera held on its poster. */
  | 'play'
  /** Another camera, from inside the camera screen. */
  | 'switch'
  /** "Go to this moment" on an event. */
  | 'moment'
  /** The camera screen, from the floating player, or the floating player, from the camera screen. */
  | 'overlay'
  | 'notification'
  /** An app of the shell, through the kit. */
  | 'app'
  /** The button on the device page of the camera. */
  | 'device'
  | 'link'

export interface LiveOpenIntent {
  readonly deviceId: number
  readonly origin: LiveOpenOrigin
  readonly atMs: number
}

/** Longer than any honest cold start, shorter than "I left it there and came back". */
export const LIVE_OPEN_INTENT_TTL_MS = 60_000

let pending: LiveOpenIntent | null = null

export function noteLiveOpen(deviceId: number, origin: LiveOpenOrigin, atMs: number = Date.now()): void {
  pending = { deviceId, origin, atMs }
}

/** The press that asked for this camera, once; `null` when none is known. */
export function takeLiveOpen(deviceId: number, nowMs: number = Date.now()): LiveOpenIntent | null {
  if (pending === null || pending.deviceId !== deviceId) return null
  const intent = pending
  pending = null
  return nowMs - intent.atMs <= LIVE_OPEN_INTENT_TTL_MS ? intent : null
}

/** The press that asked for this camera was answered without a player, or is no longer why one opens. */
export function dropLiveOpen(deviceId: number): void {
  if (pending?.deviceId === deviceId) pending = null
}

/** The camera an in-app path opens: `/camera/<id>`, or a landing whose target is a camera. */
export function cameraOfPath(path: string): number | null {
  const [pathname = '', query = ''] = path.split('#', 1)[0]?.split('?', 2) ?? []
  const direct = /^\/camera\/(\d+)\/?$/.exec(pathname)
  const landed = pathname.startsWith('/landing/') ? /^camera:(\d+)(?:@|$)/.exec(new URLSearchParams(query).get('t') ?? '') : null
  const id = Number(direct?.[1] ?? landed?.[1] ?? Number.NaN)
  return Number.isSafeInteger(id) ? id : null
}

/** A link or a notification arrived; noted only when it opens a camera. */
export function noteLiveOpenFromPath(path: string, origin: 'notification' | 'link'): void {
  const deviceId = cameraOfPath(path)
  if (deviceId !== null) noteLiveOpen(deviceId, origin)
}
