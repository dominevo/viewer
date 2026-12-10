/**
 * The answered doorbell ring, between native and the router (planning#972, SPIKE).
 *
 * Native hands over an untyped record (`callId`, `deviceId`, `hubId?`) when the
 * user answers. It came from a push, so it is parsed here before it may name a
 * route: the only place it can lead is the call screen of one camera.
 */

export interface AnsweredRing {
  /** The hub's event id of the press. */
  readonly callId: string
  readonly deviceId: number
  /** The hub the camera lives on, when the push named one. */
  readonly hubId?: string
}

const SAFE_ID = /^[A-Za-z0-9._:-]{1,128}$/

/** Null for anything that is not a well-formed answered ring. */
export function parseAnsweredRing(raw: unknown): AnsweredRing | null {
  if (typeof raw !== 'object' || raw === null) return null
  const record = raw as Readonly<Record<string, unknown>> // boundary: an untyped native event body
  const { callId, deviceId, hubId } = record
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
 * The calls the user ANSWERED in this run of the app. The call route is a URL
 * like any other, so a link can open it; only an answer recorded here may open
 * the microphone without a tap.
 */
const answeredCalls = new Set<string>()

export function noteAnsweredCall(callId: string): void {
  answeredCalls.add(callId)
}

export function isAnsweredCall(callId: string | undefined): boolean {
  return callId !== undefined && answeredCalls.has(callId)
}

/** Why the talk session of an answered call starts, or does not. */
export type TalkStart = 'start' | 'wait-audio' | 'no-two-way-audio' | 'not-answered'

/**
 * iOS: the system owns the audio session of a call and activates it a moment
 * after the answer; capturing the microphone before that fails silently. So
 * talk waits for the activation (or for the fallback timer, on a platform or a
 * build that never reports one).
 */
export function talkStartDecision(input: {
  /** False when the screen was reached by a link rather than by answering a ring. */
  readonly answered: boolean
  readonly hasTwoWayAudio: boolean
  readonly audioActive: boolean
  readonly waitedOut: boolean
}): TalkStart {
  if (!input.hasTwoWayAudio) return 'no-two-way-audio'
  if (!input.answered) return 'not-answered'
  return input.audioActive || input.waitedOut ? 'start' : 'wait-audio'
}
