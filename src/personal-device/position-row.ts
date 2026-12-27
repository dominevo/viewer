/**
 * The one position row of Settings: what the phone allows, and what a tap does (planning#1317). Pure; the row that
 * draws it is `screens/personal-device/PositionRow.tsx`.
 */
import { mapLocationPermission, type LocationPermissionSnapshot } from './permission-state.js'
import type { PersonalDeviceSettings } from './settings.js'

/** `turn-on`: the phone allows it, and the person had turned it off here. */
export type PositionRowAction = 'request' | 'open-settings' | 'turn-on'

export interface PositionRowView {
  readonly valueKey: string
  readonly noteKey: string
  readonly action: PositionRowAction
}

/** null = this phone (or this binary) has no position to speak of. */
export function positionRow(settings: Pick<PersonalDeviceSettings, 'location'>, snapshot: LocationPermissionSnapshot | null): PositionRowView | null {
  const state = mapLocationPermission(snapshot)
  if (snapshot === null || state === 'unsupported') return null
  if (state === 'undetermined') return { valueKey: 'v2.personalDevice.position.notAsked', noteKey: 'v2.personalDevice.perm.undeterminedBody', action: 'request' }
  if (state === 'refused') return { valueKey: 'v2.personalDevice.position.never', noteKey: 'v2.personalDevice.perm.refusedBody', action: 'open-settings' }
  if (state === 'services-off') return { valueKey: 'v2.personalDevice.position.servicesOff', noteKey: 'v2.personalDevice.perm.servicesOffBody', action: 'open-settings' }
  if (!settings.location) return { valueKey: 'v2.personalDevice.position.notSent', noteKey: 'v2.personalDevice.position.notSentNote', action: 'turn-on' }
  const allowed: PositionRowView = snapshot.background
    ? { valueKey: 'v2.personalDevice.position.always', noteKey: 'v2.personalDevice.position.alwaysNote', action: 'open-settings' }
    : { valueKey: 'v2.personalDevice.position.whileUsing', noteKey: 'v2.personalDevice.position.whileUsingNote', action: 'open-settings' }
  return state === 'approximate' ? { ...allowed, noteKey: 'v2.personalDevice.perm.approximateBody' } : allowed
}
