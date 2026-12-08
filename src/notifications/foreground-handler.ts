/**
 * A notification that arrives while the app is open: show the banner, list it
 * and play the sound (iOS shows nothing in the foreground unless asked).
 * Tapping one only opens the app for now.
 *
 * A no-op on web, on Android and on an iOS binary without the native module
 * (an OTA reaches those): `loadNotifications` answers `null` there.
 */
import { log } from '../lib/logger.js'
import { loadNotifications } from './native-support.js'

export function installForegroundNotificationHandler(): void {
  void loadNotifications()
    .then((notifications) => {
      notifications?.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      })
    })
    .catch((e: unknown) => {
      log.error('notifications', 'handler install failed', { error: e instanceof Error ? e.message : String(e) })
    })
}
