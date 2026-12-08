/**
 * The phone's notification state on THIS device: the native APNs token and the
 * "receive notifications" flag. Nothing here talks to a hub or a push service —
 * registration reads `getPushToken()` when it is wired.
 *
 * Both values are per device, not per hub, so the keys are not server-scoped.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { loadNotifications } from './native-support.js'

export const PUSH_TOKEN_STORAGE_KEY = 'dominevo.v2.notification-push-token'
export const NOTIFICATIONS_ENABLED_STORAGE_KEY = 'dominevo.v2.notifications-enabled'

/** The flag the operator switched on (permission is read from the system, not stored). */
export async function getNotificationsEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(NOTIFICATIONS_ENABLED_STORAGE_KEY)) === 'true'
}

export async function setNotificationsEnabled(enabled: boolean): Promise<void> {
  if (enabled) await AsyncStorage.setItem(NOTIFICATIONS_ENABLED_STORAGE_KEY, 'true')
  else await AsyncStorage.removeItem(NOTIFICATIONS_ENABLED_STORAGE_KEY)
}

/** The stored native token, or `null` when notifications are off or none was fetched. */
export async function getPushToken(): Promise<string | null> {
  if (!(await getNotificationsEnabled())) return null
  const token = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)
  return token !== null && token !== '' ? token : null
}

/**
 * Asks the OS for the native device token (APNs on iOS — not an Expo push
 * token) and keeps it. `null` when the platform handed back something that is
 * not a string, so a bad answer never lands in storage.
 */
export async function fetchAndStorePushToken(): Promise<string | null> {
  const notifications = await loadNotifications()
  if (notifications === null) return null
  const token = await notifications.getDevicePushTokenAsync()
  if (typeof token.data !== 'string' || token.data === '') return null
  await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, token.data)
  return token.data
}
