/**
 * Notification permission, as the viewer reads it.
 *
 * `expo-notifications` reports a status object per platform; the app reasons
 * over three words. `denied` is the one a button cannot fix: iOS asks once, so
 * after a refusal only the phone's Settings can change the answer.
 */
import * as Notifications from 'expo-notifications'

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

export async function readNotificationPermission(): Promise<NotificationPermission> {
  return mapPermission(await Notifications.getPermissionsAsync())
}

/** Shows the system dialog the first time; afterwards iOS answers without asking. */
export async function requestNotificationPermission(): Promise<NotificationPermission> {
  return mapPermission(await Notifications.requestPermissionsAsync())
}
