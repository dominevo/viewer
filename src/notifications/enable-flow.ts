/**
 * "Turn notifications on": the permission request, the token, the flag.
 *
 * One outcome per branch the screen renders differently. A refusal keeps the
 * flag off; iOS will not ask twice, so `denied` leads to the phone's Settings.
 */
import { log } from '../lib/logger.js'
import { requestNotificationPermission } from './permission.js'
import { fetchAndStorePushToken, setNotificationsEnabled } from './push-token.js'

export type EnableOutcome = 'enabled' | 'denied' | 'failed'

export async function enableNotifications(): Promise<EnableOutcome> {
  try {
    const permission = await requestNotificationPermission()
    if (permission !== 'granted') return 'denied'
    const token = await fetchAndStorePushToken()
    if (token === null) return 'failed'
    await setNotificationsEnabled(true)
    return 'enabled'
  } catch (e: unknown) {
    log.error('notifications', 'enable failed', { error: e instanceof Error ? e.message : String(e) })
    return 'failed'
  }
}

/** iOS cannot revoke a grant from the app: off only forgets the local flag. */
export async function disableNotifications(): Promise<void> {
  await setNotificationsEnabled(false)
}
