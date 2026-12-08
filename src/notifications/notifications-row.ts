/**
 * The Settings row "Receive notifications": what the switch shows and what the
 * subtitle says, from the system permission and the local flag.
 *
 * The switch is on only when BOTH hold — a granted permission with the flag off
 * (the operator turned it off) and a flag still on after the system revoked
 * the permission both read as off.
 */
import type { NotificationPermission } from './permission.js'

export type NotificationsRowState = 'on' | 'off' | 'denied'

export function notificationsRowState(permission: NotificationPermission, enabled: boolean): NotificationsRowState {
  if (permission === 'denied') return 'denied'
  return permission === 'granted' && enabled ? 'on' : 'off'
}

export const NOTIFICATIONS_ROW_SUBTITLE_KEYS: Readonly<Record<NotificationsRowState, string>> = {
  on: 'v2.notifications.rowOn',
  off: 'v2.notifications.rowOff',
  denied: 'v2.notifications.rowDenied',
}

/** The three promises the pre-permission screen makes; each has a title and a body in the locales. */
export const NOTIFICATION_POINT_KEYS = ['automatic', 'chosen', 'withDevice'] as const
