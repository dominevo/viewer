/**
 * A notification that arrives while the app is open: show the banner, list it
 * and play the sound (iOS shows nothing in the foreground unless asked).
 * Tapping one only opens the app for now.
 */
import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'

export function installForegroundNotificationHandler(): void {
  if (Platform.OS === 'web') return
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  })
}
