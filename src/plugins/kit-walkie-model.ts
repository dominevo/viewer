/**
 * kit-walkie-model — what an Intercom app sees of the walkie (host API 24, planning#1475), as pure rules over the
 * host's `IntercomHandle`. The native engine, the audio claim and the push-kit module stay in the host: an app gets
 * rows, a state and three verbs, never a port. A platform that cannot run it is a NAMED state, never an empty screen.
 */
import type { IntercomHandle } from '../intercom/use-intercom.js'
import type { IntercomRegistration, IntercomRow, IntercomRowState, IntercomUnsupportedWhy } from '../intercom/intercom-model.js'

/** `web`: a browser has no walkie. `no-native-module`: this binary lacks it (Android, an older build). `switched-off`: this build left it off. */
export type KitWalkieUnsupportedWhy = IntercomUnsupportedWhy

export type KitWalkieSupport =
  | { readonly status: 'checking' }
  | { readonly status: 'supported' }
  | { readonly status: 'unsupported'; readonly why: KitWalkieUnsupportedWhy }

/** `ready` can be talked to; `dnd` has do-not-disturb on; `unreachable` is not connected right now. */
export type KitWalkieTargetState = IntercomRowState

export interface KitWalkieTarget {
  /** Stable list key; `press` takes it. */
  readonly key: string
  readonly kind: 'group' | 'device'
  readonly name: string
  /** Whose device it is (a device only). */
  readonly ownerName: string | null
  readonly state: KitWalkieTargetState
  readonly talkable: boolean
}

/**
 * `pending`: not read yet. `unanswered`: the hub did not answer (or no registration read could run): never "nobody to
 * call". `answered`: the lists, possibly both empty.
 */
export type KitWalkieTargets =
  | { readonly status: 'pending' }
  | { readonly status: 'unanswered' }
  | { readonly status: 'answered'; readonly groups: readonly KitWalkieTarget[]; readonly devices: readonly KitWalkieTarget[] }

/** `unknown`: not read yet or failed. `missing`: this phone is not a personal device on the hub. */
export type KitWalkieRegistration = IntercomRegistration | 'pending'

export type KitWalkieTalk =
  | { readonly phase: 'idle' }
  /** The floor is being asked for, is held, or was refused (`refused`: busy, nobody reachable). */
  | { readonly phase: 'starting' | 'talking' | 'refused'; readonly target: KitWalkieTarget }

export interface KitWalkie {
  readonly support: KitWalkieSupport
  readonly registration: KitWalkieRegistration
  readonly targets: KitWalkieTargets
  readonly doNotDisturb: boolean
  /** Other devices can call this one. */
  readonly canBeCalled: boolean
  readonly talk: KitWalkieTalk
  /** Starts asking for the floor on a row's `key`; nothing for a key that is not in the answered list or is not talkable. */
  readonly press: (key: string) => void
  /** Lifts the finger: gives the floor back (or withdraws the ask). */
  readonly release: () => void
  readonly dismissRefusal: () => void
  readonly setDoNotDisturb: (enabled: boolean) => void
  /** Reads the target list and the do-not-disturb switch again. */
  readonly refresh: () => void
}

export function kitTargetOf(row: IntercomRow): KitWalkieTarget {
  return { key: row.key, kind: row.ref.kind, name: row.name, ownerName: row.ownerName, state: row.state, talkable: row.state === 'ready' }
}

export function kitSupportOf(handle: Pick<IntercomHandle, 'support' | 'unsupportedWhy'>): KitWalkieSupport {
  if (handle.support === 'checking') return { status: 'checking' }
  if (handle.support === 'supported') return { status: 'supported' }
  return { status: 'unsupported', why: handle.unsupportedWhy ?? 'no-native-module' }
}

export function kitTargetsOf(targets: IntercomHandle['targets']): KitWalkieTargets {
  if (targets === null) return { status: 'pending' }
  if (targets.status === 'unanswered') return { status: 'unanswered' }
  return { status: 'answered', groups: targets.list.groups.map(kitTargetOf), devices: targets.list.devices.map(kitTargetOf) }
}

export function kitTalkOf(talk: IntercomHandle['talk']): KitWalkieTalk {
  return talk.phase === 'idle' ? { phase: 'idle' } : { phase: talk.phase, target: kitTargetOf(talk.target) }
}

/** The host row behind a kit key, or `undefined` when the list is not answered or has no such row. */
export function rowByKey(targets: IntercomHandle['targets'], key: string): IntercomRow | undefined {
  if (targets === null || targets.status !== 'answered') return undefined
  return [...targets.list.groups, ...targets.list.devices].find((row) => row.key === key)
}
