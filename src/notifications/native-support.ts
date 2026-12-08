/**
 * Is this binary able to do notifications at all — and the only door to
 * `expo-notifications`.
 *
 * Installs from before the module shipped have no `ExpoNotifications*` native
 * code, and an OTA update reaches them. A static `import 'expo-notifications'`
 * evaluates native-module lookups at load and would crash the app on those, so
 * the library is imported lazily, and only after this check passes. Scope is
 * iOS for now.
 */
import { requireOptionalNativeModule } from 'expo-modules-core'
import { Platform } from 'react-native'

/** The permissions module expo-notifications registers on iOS (`PermissionsModule.swift`). */
export const NOTIFICATIONS_NATIVE_MODULE = 'ExpoNotificationPermissionsModule'

/** Pure core, so the platform x module-present matrix is testable. */
export function notificationsSupportedOn(os: string, nativeModulePresent: boolean): boolean {
  return os === 'ios' && nativeModulePresent
}

export function notificationsSupported(): boolean {
  return notificationsSupportedOn(Platform.OS, requireOptionalNativeModule(NOTIFICATIONS_NATIVE_MODULE) !== null)
}

export type NotificationsModule = typeof import('expo-notifications')

/** The library, or `null` on a binary / platform that cannot use it. Never throws at import time. */
export async function loadNotifications(): Promise<NotificationsModule | null> {
  if (!notificationsSupported()) return null
  return import('expo-notifications')
}
