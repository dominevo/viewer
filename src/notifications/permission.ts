/**
 * Notification permission, as the viewer reads it.
 *
 * `expo-notifications` reports a status object per platform; the app reasons
 * over three words. `denied` is the one a button cannot fix: iOS asks once, so
 * after a refusal only the phone's Settings can change the answer.
 */
import { loadNotifications } from './native-support.js'

export type NotificationPermission = 'undetermined' | 'granted' | 'denied'

interface PermissionReading {
  readonly status: string
  readonly granted: boolean
}

/** Provisional and ephemeral grants arrive as `granted: true` with another iOS status. */
export function mapPermission(reading: PermissionReading): NotificationPermission {
  if (reading.granted || reading.status === 'granted') return 'granted'
  if (reading.status === 'denied') return 'denied'
  return 'undetermined'
}

/** A binary without the native module cannot be asked: it reads as `undetermined`. */
export async function readNotificationPermission(): Promise<NotificationPermission> {
  const notifications = await loadNotifications()
  return notifications === null ? 'undetermined' : mapPermission(await notifications.getPermissionsAsync())
}

/** Shows the system dialog the first time; afterwards iOS answers without asking. */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  const notifications = await loadNotifications()
  return notifications === null ? 'undetermined' : mapPermission(await notifications.requestPermissionsAsync())
}
