/**
 * What the hub is told about this phone's access to the position, with every report: the "Position with the app closed"
 * switch and what the system allows right now (planning#1317). It lets the hub tell "not moving" from "not allowed".
 */
import type { LocationPermissionSnapshot } from './permission-state.js'
import type { PersonalDeviceSettings } from './settings.js'

export interface PositionAccess {
  /** The switch "Position with the app closed". */
  readonly background: boolean
  /** What the system says now; a restricted phone is `denied`. */
  readonly permission: 'always' | 'when-in-use' | 'denied' | 'not-determined'
  /** `false` only when the person allows an approximate position; left out otherwise. */
  readonly precise?: boolean
}

/** `null` when the permission could not be read: then nothing is claimed about it. */
export function positionAccessOf(
  settings: Pick<PersonalDeviceSettings, 'backgroundLocation'>,
  snapshot: LocationPermissionSnapshot | null,
): PositionAccess | null {
  if (snapshot === null) return null
  const background = settings.backgroundLocation === true
  if (!snapshot.granted) return { background, permission: snapshot.asked ? 'denied' : 'not-determined' }
  return {
    background,
    permission: snapshot.background ? 'always' : 'when-in-use',
    ...(snapshot.approximate ? { precise: false } : {}),
  }
}
