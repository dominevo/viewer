/**
 * The state logic of the first-run setup, two steps (planning#1098): step 1 asks the phone's permissions,
 * step 2 chooses what is sent. Pure: the screen feeds it the OS answers and draws what it says.
 *
 * A permission request has exactly three looks. `pending` carries a button that asks; `granted` carries a
 * check and the result, nothing to press; `refused` is neutral, says what it means, and carries the one
 * button that can still change it.
 */
import type { NotificationPermission } from '../notifications/permission.js'
import { canReadLocation, type LocationPermissionState } from './permission-state.js'

export type SetupStep = 1 | 2
export const SETUP_STEP_COUNT = 2

export type PermissionRequestStatus = 'pending' | 'granted' | 'refused'
export type PermissionRequestAction = 'request' | 'open-settings'

export interface PermissionRequestView {
  readonly status: PermissionRequestStatus
  /** What the row says under its label: the reason to allow, the result, or what a refusal means. */
  readonly descriptionKey: string
  /** The granted result beside the check; null unless `granted`. */
  readonly resultKey: string | null
  /** The button the row carries; null when there is nothing left to press. */
  readonly action: PermissionRequestAction | null
}

function granted(descriptionKey: string, resultKey: string): PermissionRequestView {
  return { status: 'granted', descriptionKey, resultKey, action: null }
}

/** The location request row; null where the phone has no location to ask for (the row is not drawn). */
export function locationRequestView(state: LocationPermissionState, canAskAgain: boolean): PermissionRequestView | null {
  switch (state) {
    case 'unsupported':
      return null
    case 'undetermined':
      return { status: 'pending', descriptionKey: 'v2.personalDevice.setup.locationPending', resultKey: null, action: 'request' }
    case 'always':
      return granted('v2.personalDevice.setup.locationAlways', 'v2.personalDevice.setup.resultAlways')
    case 'while-using':
      return granted('v2.personalDevice.setup.locationWhileUsing', 'v2.personalDevice.setup.resultWhileUsing')
    case 'approximate':
      return granted('v2.personalDevice.setup.locationApproximate', 'v2.personalDevice.setup.resultApproximate')
    case 'services-off':
      return { status: 'refused', descriptionKey: 'v2.personalDevice.setup.locationServicesOff', resultKey: null, action: 'open-settings' }
    case 'refused':
      return {
        status: 'refused',
        descriptionKey: 'v2.personalDevice.setup.locationRefused',
        resultKey: null,
        action: canAskAgain ? 'request' : 'open-settings',
      }
  }
}

/** The notifications request row. A grant with the local flag off is still pending: allowing it needs a tap, not a prompt. */
export function notificationsRequestView(permission: NotificationPermission, enabled: boolean): PermissionRequestView {
  if (permission === 'denied') {
    return { status: 'refused', descriptionKey: 'v2.personalDevice.setup.notificationsRefused', resultKey: null, action: 'open-settings' }
  }
  if (permission === 'granted' && enabled) return granted('v2.personalDevice.setup.notificationsGranted', 'v2.personalDevice.setup.resultAllowed')
  return { status: 'pending', descriptionKey: 'v2.personalDevice.setup.notificationsPending', resultKey: null, action: 'request' }
}

/** What the location switch is set to when step 1 is left: on only when the phone can actually read a position. */
export function locationSettingAfterPermissions(state: LocationPermissionState): boolean {
  return canReadLocation(state)
}

/**
 * Why the location switch of step 2 is locked off, as a locale key; null when it is free. A phone with no
 * location at all is not locked: there was no permission to refuse.
 */
export function locationLockReason(state: LocationPermissionState): string | null {
  switch (state) {
    case 'refused':
      return 'v2.personalDevice.setup.lockRefused'
    case 'undetermined':
      return 'v2.personalDevice.setup.lockNotAsked'
    case 'services-off':
      return 'v2.personalDevice.setup.lockServicesOff'
    case 'always':
    case 'while-using':
    case 'approximate':
    case 'unsupported':
      return null
  }
}
