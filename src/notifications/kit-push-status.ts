/**
 * kit-push-status — what a plugin app (the Notifications app's "This phone") is told about push on THIS phone
 * (host API 10, planning#1252). Pure: the state is derived from the same three facts the Settings row reads
 * (`notifications-row.ts`): the system permission, the local switch and what the hub on screen holds.
 */
import type { NotificationPermission } from './permission.js'
import type { HubRegistrationView } from './notifications-row.js'

export type KitPushState = 'unsupported' | 'unknown' | 'not-asked' | 'denied' | 'registering' | 'registered' | 'error'

export interface KitPushFacts {
  /** The binary can do notifications at all (`notificationsSupported`). */
  readonly supported: boolean
  /** The permission and the local switch have been read at least once (`useNotificationsStore.loaded`). */
  readonly loaded: boolean
  readonly permission: NotificationPermission
  /** The local "Receive notifications" flag. */
  readonly enabled: boolean
  readonly registration: HubRegistrationView
}

/**
 * `unknown` is the answer until the permission has been read: an unread state is never reported as `not-asked`.
 * `not-asked` also covers a granted phone whose local switch is off: nothing registers it until the person
 * turns it on, which `requestPermission` opens. `registering` is granted + on + no registration on screen for
 * the hub in use: the hub has not answered yet, this phone never synced with it, or the last sync's state belongs
 * to another hub.
 */
export function kitPushState({ supported, loaded, permission, enabled, registration }: KitPushFacts): KitPushState {
  if (!supported) return 'unsupported'
  if (!loaded) return 'unknown'
  if (permission === 'denied') return 'denied'
  if (permission !== 'granted' || !enabled) return 'not-asked'
  if (registration === 'registered') return 'registered'
  return registration === 'failed' ? 'error' : 'registering'
}

/** What `requestPermission` does in a state: open the pre-permission screen, retry the registration, or nothing. */
export type KitPushAction = 'permission-screen' | 'register' | 'none'

export function kitPushAction(state: KitPushState): KitPushAction {
  switch (state) {
    case 'not-asked':
    case 'denied':
      return 'permission-screen'
    case 'registering':
    case 'error':
      return 'register'
    case 'registered':
    case 'unsupported':
    case 'unknown':
      return 'none'
  }
}

/** The locale key of the one-line reason a state shows; `null` where there is nothing to explain. */
export function kitPushDetailKey(state: KitPushState): string | null {
  switch (state) {
    case 'not-asked':
      return 'v2.notifications.rowOff'
    case 'denied':
      return 'v2.notifications.rowDenied'
    case 'registering':
      return 'v2.notifications.rowUnregistered'
    case 'error':
    case 'registered':
    case 'unsupported':
    case 'unknown':
      return null
  }
}
