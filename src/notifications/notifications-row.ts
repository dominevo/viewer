/**
 * The Settings row "Receive notifications": what the switch shows and what the
 * subtitle says, from the system permission and the local flag.
 *
 * The switch is on only when ALL hold: a granted permission, the local flag, and
 * a registration at the hub on screen. A granted, enabled phone that this hub does
 * not know reads `unregistered`, never `on`; a flag still on after the system
 * revoked the permission reads off.
 */
import type { NotificationPermission } from './permission.js'
import type { RegistrationState } from './registration/coordinator.js'

/** `unregistered`: allowed and switched on, but THIS hub holds no registration of the phone (yet). */
export type NotificationsRowState = 'on' | 'off' | 'denied' | 'unregistered'

/** What the current hub says about this phone: a registration that was tried and failed still counts as "on". */
export type HubRegistrationView = 'registered' | 'failed' | 'none'

/** The last sync's state, read for the hub on screen: a state of another hub (or of none) is `none`. */
export function hubRegistrationView(
  status: { readonly hubKey: string | null; readonly state: RegistrationState },
  activeHubKey: string | null,
): HubRegistrationView {
  if (activeHubKey === null || status.hubKey !== activeHubKey) return 'none'
  if (status.state.kind === 'registered') return 'registered'
  return status.state.kind === 'failed' ? 'failed' : 'none'
}

export function notificationsRowState(
  permission: NotificationPermission,
  enabled: boolean,
  registration: HubRegistrationView,
): NotificationsRowState {
  if (permission === 'denied') return 'denied'
  if (permission !== 'granted' || !enabled) return 'off'
  return registration === 'none' ? 'unregistered' : 'on'
}

export const NOTIFICATIONS_ROW_SUBTITLE_KEYS: Readonly<Record<NotificationsRowState, string>> = {
  on: 'v2.notifications.rowOn',
  off: 'v2.notifications.rowOff',
  denied: 'v2.notifications.rowDenied',
  unregistered: 'v2.notifications.rowUnregistered',
}

/** The three promises the pre-permission screen makes; each has a title and a body in the locales. */
export const NOTIFICATION_POINT_KEYS = ['automatic', 'chosen', 'withDevice'] as const
