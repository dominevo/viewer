/**
 * The answered doorbell ring, between native and the router (planning#972).
 *
 * Native hands over an untyped record (`callId`, `deviceId`, `hubId?`) when the
 * user answers. It came from a push, so it is parsed here before it may name a
 * route: the only place it can lead is the call screen of one camera.
 */
import type { CallSound } from './call-sound.js'

export interface AnsweredRing {
  /** The hub's event id of the press. */
  readonly callId: string
  readonly deviceId: number
  /** The hub the camera lives on, as the relay names it (`getPushRelayInfo().hubId`), when the push named one. */
  readonly hubId?: string
}

const SAFE_ID = /^[A-Za-z0-9._:-]{1,128}$/

/** Null for anything that is not a well-formed answered ring. */
export function parseAnsweredRing(raw: unknown): AnsweredRing | null {
  if (typeof raw !== 'object' || raw === null) return null
  const callId: unknown = Reflect.get(raw, 'callId')
  const deviceId: unknown = Reflect.get(raw, 'deviceId')
  const hubId: unknown = Reflect.get(raw, 'hubId')
  if (typeof callId !== 'string' || !SAFE_ID.test(callId)) return null
  if (typeof deviceId !== 'number' || !Number.isInteger(deviceId) || deviceId <= 0) return null
  if (hubId !== undefined && hubId !== null && (typeof hubId !== 'string' || !SAFE_ID.test(hubId))) return null
  return typeof hubId === 'string' ? { callId, deviceId, hubId } : { callId, deviceId }
}

/** The one route an answered ring opens. */
export function callRoutePath(ring: AnsweredRing): string {
  return `/call/${ring.deviceId}?callId=${encodeURIComponent(ring.callId)}`
}

/**
 * The same answer reaches JS twice on a warm start (the event AND the stored
 * record); it must open one screen. Returns a function that says whether a
 * ring is new.
 */
export function createRingDedupe(): (ring: AnsweredRing) => boolean {
  let last: string | null = null
  return (ring) => {
    if (last === ring.callId) return false
    last = ring.callId
    return true
  }
}

/**
 * The calls the user ANSWERED in this run of the app, and the saved server each one belongs to (null: the active one).
 * The call route is a URL like any other, so a link can open it; only an answer recorded here is a system call
 * (its audio session belongs to the system, and the talk button mutes instead of closing the session). The
 * microphone is never opened by an answer: it is off until the user turns it on.
 */
interface AnsweredCall {
  readonly serverId: string | null
  readonly sound: CallSound
  readonly deviceId: number | undefined
}

const answeredCalls = new Map<string, AnsweredCall>()

export function noteAnsweredCall(callId: string, serverId: string | null = null, sound: CallSound = 'webrtc', deviceId?: number): void {
  answeredCalls.set(callId, { serverId, sound, deviceId })
}

export function forgetAnsweredCalls(): void {
  answeredCalls.clear()
}

/** Every call answered in this run of the app, over or not. */
export function listAnsweredCalls(): readonly (AnsweredCall & { readonly callId: string })[] {
  return [...answeredCalls].map(([callId, call]) => ({ callId, ...call }))
}

/** Who carries the sound of this call, as decided at its answer; `webrtc` for a call that was not answered here. */
export function callSoundOf(callId: string | undefined): CallSound {
  return (callId === undefined ? undefined : answeredCalls.get(callId)?.sound) ?? 'webrtc'
}

export function isAnsweredCall(callId: string | undefined): boolean {
  return callId !== undefined && answeredCalls.has(callId)
}

/** The saved server an answered call was opened on; null for the active one or an unknown call. */
export function answeredCallServer(callId: string): string | null {
  return answeredCalls.get(callId)?.serverId ?? null
}

/** Which saved server an answered ring is opened on. */
export type RingServerDecision =
  | { readonly kind: 'active' }
  | { readonly kind: 'switch'; readonly serverId: string }
  /** The ring names no hub, or one no registration here knows, and several servers are saved: opening a camera id on a guess
   *  could put the microphone on the wrong camera. */
  | { readonly kind: 'refuse' }

export function decideRingServer(input: {
  readonly ringHubId: string | undefined
  readonly activeServerId: string | null
  readonly savedServerIds: readonly string[]
  /** The saved server whose registration holds `ringHubId`, or null. */
  readonly serverIdForHub: string | null
}): RingServerDecision {
  const { ringHubId, activeServerId, savedServerIds, serverIdForHub } = input
  if (ringHubId === undefined) return savedServerIds.length > 1 ? { kind: 'refuse' } : { kind: 'active' }
  if (serverIdForHub !== null && savedServerIds.includes(serverIdForHub)) {
    return serverIdForHub === activeServerId ? { kind: 'active' } : { kind: 'switch', serverId: serverIdForHub }
  }
  return savedServerIds.length <= 1 ? { kind: 'active' } : { kind: 'refuse' }
}
