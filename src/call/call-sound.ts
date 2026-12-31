/**
 * The sound of an answered ring call: who carries it, what native says of it, and the words for that (planning#1756).
 *
 * `webrtc`: the screen listens and talks itself. `native`: the phone's own call does, over the hub's live protocol,
 * and the screen only shows the picture. `page`: that protocol is chosen and native knows no call (Android below 8, a
 * ring before the app first told native the choice): the live page plays the sound and talks, on that protocol.
 * `needs-update`: the binary has no native sound at all. With that protocol chosen there is no way back to WebRTC.
 */
export type CallSound = 'webrtc' | 'native' | 'page' | 'needs-update'

const STATES = ['preparing', 'ringing', 'connecting', 'live', 'reconnecting', 'ended'] as const
export type NativeCallState = (typeof STATES)[number]

export interface NativeCallStatus {
  readonly callId: string
  readonly state: NativeCallState
  readonly muted: boolean
  readonly microphoneDenied: boolean
  /** A sleeping camera is coming up, or the camera gives no sound. */
  readonly sound: 'pending' | 'waking' | 'silent' | 'on'
  /** Native cannot serve the call with a pass of its own: the app is to hand one. */
  readonly needsPass: boolean
  /** Native has a credential for the call: it tells the hub of the end itself. */
  readonly tellsHub: boolean
  /** Why it is over, as native says it. */
  readonly end?: string
  /** It failed, and nobody asked it to end: never connected, or lost. */
  readonly failure?: 'not-connected' | 'lost'
  /** Native told the person of the failure with a notification: the page has nothing to add. */
  readonly notified?: true
}

/** Null for anything that is not a state of a call. */
export function parseCallStatus(raw: unknown): NativeCallStatus | null {
  if (typeof raw !== 'object' || raw === null) return null
  const callId: unknown = Reflect.get(raw, 'callId')
  const state = STATES.find((known) => known === Reflect.get(raw, 'state'))
  if (typeof callId !== 'string' || state === undefined) return null
  const heard: unknown = Reflect.get(raw, 'sound')
  const end: unknown = Reflect.get(raw, 'end')
  const failure: unknown = Reflect.get(raw, 'failure')
  return {
    callId,
    state,
    muted: Reflect.get(raw, 'muted') !== false,
    microphoneDenied: Reflect.get(raw, 'microphoneDenied') === true,
    sound: heard === 'waking' || heard === 'silent' || heard === 'on' ? heard : 'pending',
    needsPass: Reflect.get(raw, 'needsPass') === true,
    tellsHub: Reflect.get(raw, 'tellsHub') === true,
    ...(typeof end === 'string' ? { end } : {}),
    ...(failure === 'not-connected' || failure === 'lost' ? { failure } : {}),
    ...(Reflect.get(raw, 'notified') === true ? { notified: true as const } : {}),
  }
}

/** The one end the person is told of when the page closes over it: only an update of the hub helps. */
export const HUB_TOO_OLD = 'hub-too-old'

const ENDED_KEYS: Readonly<Record<string, string>> = {
  'too-long': 'v2.call.endedTooLong',
  interrupted: 'v2.call.endedInterrupted',
  [HUB_TOO_OLD]: 'v2.call.endedHubOld',
}

const FAILED_KEYS = { 'not-connected': 'v2.call.failedConnect', lost: 'v2.call.failedLost' } as const

function endedKey({ end, failure }: NativeCallStatus): string {
  // Only an update of the hub helps there: that is what is said.
  if (end !== HUB_TOO_OLD && failure !== undefined) return FAILED_KEYS[failure]
  return ENDED_KEYS[end ?? ''] ?? 'v2.call.ended'
}

/** The line under the camera's name in a call with native sound. */
export function nativeCallKey(status: NativeCallStatus | null, canTalk: boolean): string {
  if (status === null) return 'v2.call.connecting'
  if (status.state === 'ended') return endedKey(status)
  if (status.state === 'reconnecting') return 'v2.call.reconnecting'
  if (status.state === 'preparing') return 'v2.call.preparing'
  if (status.state === 'ringing') return 'v2.call.ringing'
  if (status.sound === 'waking') return 'v2.call.waking'
  if (status.state === 'connecting') return 'v2.call.connecting'
  if (status.microphoneDenied) return 'v2.call.micDenied'
  if (status.sound === 'silent') return 'v2.call.silentCamera'
  if (!canTalk) return 'v2.call.listenOnly'
  return status.muted ? 'v2.call.micOff' : 'v2.call.talking'
}
