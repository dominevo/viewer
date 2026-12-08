import { router, useRootNavigationState } from 'expo-router'
import { useEffect } from 'react'
import { Linking } from 'react-native'
import { useAppStore } from '../apps/app-store.js'
import { log } from '../lib/logger.js'
import { installNotificationResponseRouting } from './response-routing.js'

/**
 * Starts routing notification taps once the router can navigate (before that
 * `router.navigate` throws). Renders nothing.
 */
export function NotificationRouting(): null {
  const navigationKey = useRootNavigationState()?.key
  useEffect(() => {
    if (!navigationKey) return undefined
    return installNotificationResponseRouting({
      applyIncomingLink: (path) => useAppStore.getState().applyIncomingLink(path),
      navigate: (path) => router.navigate(path as Parameters<typeof router.navigate>[0]),
      openExternal: (url) => {
        Linking.openURL(url).catch((e: unknown) => {
          log.warn('notifications', 'external link did not open', { error: e instanceof Error ? e.message : String(e) })
        })
      },
    })
  }, [navigationKey])
  return null
}
