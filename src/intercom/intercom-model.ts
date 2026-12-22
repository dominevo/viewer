/**
 * intercom-model — what the Intercom screen draws and does, as pure rules (planning#1305).
 *
 * The native walkie module (`dominevo-push-kit`) owns the channel, the hub calls and the microphone; this file only
 * turns its answers into rows and runs the hold-to-talk state machine. A target list that did not ANSWER is its own
 * state, never an empty list: "nobody to call" is claimed only from a list that came back empty (D315).
 */
import type { WalkieTargetItem, WalkieTargetRef } from 'dominevo-push-kit'

/** Why a row cannot be talked to; `ready` rows can. */
export type IntercomRowState = 'ready' | 'dnd' | 'unreachable'

export interface IntercomRow {
  /** Stable list key: kind + id. */
  readonly key: string
  readonly ref: WalkieTargetRef
  readonly name: string
  /** Whose device it is (a device row only). */
  readonly ownerName: string | null
  readonly state: IntercomRowState
}

export interface IntercomList {
  readonly groups: readonly IntercomRow[]
  readonly devices: readonly IntercomRow[]
}

/** The native list as the screen reads it: not answered (hub unreachable, no module) or answered, possibly empty. */
export type IntercomTargets =
  | { readonly status: 'unanswered' }
  | { readonly status: 'answered'; readonly list: IntercomList }

function rowState(item: WalkieTargetItem): IntercomRowState {
  if (item.available !== false) return 'ready'
  return item.reason === 'dnd' ? 'dnd' : 'unreachable'
}

function rowOf(item: WalkieTargetItem): IntercomRow {
  return {
    key: `${item.kind}:${String(item.id)}`,
    ref: item.kind === 'device' ? { kind: 'device', id: item.id } : { kind: 'group', id: item.id },
    name: item.name,
    ownerName: item.kind === 'device' && item.ownerName !== undefined && item.ownerName !== '' ? item.ownerName : null,
    state: rowState(item),
  }
}

/** Groups first (a household call), then devices; each in the order the hub sent them. */
export function buildIntercomList(items: readonly WalkieTargetItem[]): IntercomList {
  const rows = items.map(rowOf)
  return { groups: rows.filter((r) => r.ref.kind === 'group'), devices: rows.filter((r) => r.ref.kind === 'device') }
}

/** `null` from the native side is "the hub did not answer", never an empty list. */
export function targetsOf(items: readonly WalkieTargetItem[] | null): IntercomTargets {
  return items === null ? { status: 'unanswered' } : { status: 'answered', list: buildIntercomList(items) }
}

export function isTalkable(row: IntercomRow): boolean {
  return row.state === 'ready'
}

/**
 * Whether the screen can work at all on this device. `unsupported`: no native module (Android, web, an older
 * binary) or the build left the walkie switched off (the .dev bundle).
 */
export type IntercomSupport = 'checking' | 'unsupported' | 'supported'

export function supportOf(input: { readonly moduleAvailable: boolean; readonly enabled: boolean | null }): IntercomSupport {
  if (!input.moduleAvailable) return 'unsupported'
  if (input.enabled === null) return 'checking'
  return input.enabled ? 'supported' : 'unsupported'
}

/**
 * WHY a walkie cannot run here, named: a browser has no walkie at all; a binary without the native module (Android,
 * one built before it) cannot; a build that left it switched off (the .dev bundle) will not.
 */
export type IntercomUnsupportedWhy = 'web' | 'no-native-module' | 'switched-off'

export function unsupportedWhyOf(input: { readonly platform: string; readonly moduleAvailable: boolean }): IntercomUnsupportedWhy {
  if (input.platform === 'web') return 'web'
  return input.moduleAvailable ? 'switched-off' : 'no-native-module'
}

/**
 * Whether this phone is a personal device on the hub. `unknown` is a read that has not answered or failed:
 * "not set up" is claimed only from `missing`, an answer of "no registration" (D315).
 */
export type IntercomRegistration = 'unknown' | 'registered' | 'missing'

/** `undefined`: not read yet or the read failed; `null`: read, and there is none. */
export function registrationOf(deviceId: number | null | undefined): IntercomRegistration {
  if (deviceId === undefined) return 'unknown'
  return deviceId === null ? 'missing' : 'registered'
}

// ── Hold-to-talk ─────────────────────────────────────────────────────

export type TalkState =
  | { readonly phase: 'idle' }
  /**
   * The floor was asked for; `released` is a finger that lifted before the answer, `ended` a channel end that
   * overtook it. A refusal still lands as `refused` in both cases; a grant is dropped.
   */
  | { readonly phase: 'starting'; readonly target: IntercomRow; readonly released: boolean; readonly ended: boolean }
  | { readonly phase: 'talking'; readonly target: IntercomRow }
  /** The system or the hub refused the floor (busy, nobody reachable). */
  | { readonly phase: 'refused'; readonly target: IntercomRow }

export type TalkEvent =
  | { readonly type: 'press'; readonly row: IntercomRow }
  | { readonly type: 'release' }
  | { readonly type: 'started'; readonly ok: boolean }
  /** The channel ended by itself (the hub's idle / max timeout, the system PTT UI). */
  | { readonly type: 'ended' }
  | { readonly type: 'dismiss' }

export const TALK_IDLE: TalkState = { phase: 'idle' }

export function talkReducer(state: TalkState, event: TalkEvent): TalkState {
  switch (event.type) {
    case 'press':
      // One floor at a time, and only on a row that can be talked to.
      if ((state.phase !== 'idle' && state.phase !== 'refused') || !isTalkable(event.row)) return state
      return { phase: 'starting', target: event.row, released: false, ended: false }
    case 'release':
      if (state.phase === 'starting') return state.released ? state : { ...state, released: true }
      return state.phase === 'talking' ? TALK_IDLE : state
    case 'started':
      if (state.phase !== 'starting') return state
      if (!event.ok) return { phase: 'refused', target: state.target }
      return state.released || state.ended ? TALK_IDLE : { phase: 'talking', target: state.target }
    case 'ended':
      // Native can emit the end before the start's own answer: keep waiting for it so a refusal is still shown.
      if (state.phase === 'starting') return state.ended ? state : { ...state, ended: true }
      return state.phase === 'talking' ? TALK_IDLE : state
    case 'dismiss':
      return state.phase === 'refused' ? TALK_IDLE : state
  }
}

/** True while this screen holds (or is asking for) the floor: the native `stopTalk` is owed when it turns false. */
export function holdsFloor(state: TalkState): boolean {
  return state.phase === 'starting' || state.phase === 'talking'
}

/**
 * Whether a native walkie phase keeps the phone's audio busy: the floor being asked for, the microphone open, an
 * incoming voice playing, or `ended` — which the native side announces while the speaker's last queued audio is still
 * playing out, and follows with `idle` (or `onWalkieEnded`) once it has. Anything else (idle, a phase this build does
 * not know) leaves it free.
 */
export function walkiePhaseHoldsAudio(phase: unknown): boolean {
  return phase === 'requesting' || phase === 'talking' || phase === 'receiving' || phase === 'ended'
}
