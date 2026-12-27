/**
 * What the phone's own permission lets this app do with the position NOW, and what the hub is told about it
 * (planning#1317). The permission alone decides: Always = also with the app closed, While using = only with it open.
 * `settings.location` is `false` only for a person who had turned the position off and has not said yes since.
 */
import type { LocationPermissionSnapshot } from './permission-state.js'
import type { PersonalDeviceSettings } from './settings.js'

type PositionChoice = Pick<PersonalDeviceSettings, 'location'>

/** `unknown` = the phone did not say: nothing is sent, and nothing is stopped or deleted either. */
export type PositionVerdict = 'send' | 'nothing' | 'unknown'

export function positionVerdict(settings: PositionChoice, snapshot: LocationPermissionSnapshot | null, appClosed: boolean): PositionVerdict {
  if (!settings.location) return 'nothing'
  if (snapshot === null) return 'unknown'
  return snapshot.granted && (snapshot.background || !appClosed) ? 'send' : 'nothing'
}

export interface PositionAccess {
  /** The position is sent with the app closed too. */
  readonly background: boolean
  /** What the system says now; a restricted phone is `denied`. */
  readonly permission: 'always' | 'when-in-use' | 'denied' | 'not-determined'
  /** `false` only when the person allows an approximate position; left out otherwise. */
  readonly precise?: boolean
  /** `false` only while the phone allows the position and the person does not send it; left out otherwise. */
  readonly sent?: boolean
}

/** `null` when the permission could not be read: then nothing is claimed about it. */
export function positionAccessOf(settings: PositionChoice, snapshot: LocationPermissionSnapshot | null): PositionAccess | null {
  if (snapshot === null) return null
  if (!snapshot.granted) return { background: false, permission: snapshot.asked ? 'denied' : 'not-determined' }
  return {
    background: snapshot.background && settings.location,
    permission: snapshot.background ? 'always' : 'when-in-use',
    ...(snapshot.approximate ? { precise: false } : {}),
    ...(settings.location ? {} : { sent: false }),
  }
}
