import { router, useRootNavigationState } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Linking } from 'react-native'
import { useAppStore } from '../apps/app-store.js'
import { useServer } from '../app/ServerProvider.js'
import { isFailedCallCamera } from '../call/failed-call-page.js'
import { sameHubOrigin } from '../connection/hub-origin.js'
import { log } from '../lib/logger.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { forwardNativeLogs, forwardNativeLogsOnce } from './native-log-forward.js'
import { installNotificationResponseRouting } from './response-routing.js'

/**
 * Starts routing notification taps once the router can navigate (before that
 * `router.navigate` throws). Renders nothing.
 */
export function NotificationRouting(): null {
  const navigationKey = useRootNavigationState()?.key
  const foreground = useAppForeground()
  // At start whatever the app state (a background launch never reaches the foreground), then on every
  // return to the foreground: what the extensions logged meanwhile.
  useEffect(() => {
    void forwardNativeLogsOnce()
  }, [])
  useEffect(() => {
    if (foreground) void forwardNativeLogs()
  }, [foreground])
  const { servers } = useServer()
  // Read at tap time, so a server list that loads after install is honoured.
  const serversRef = useRef(servers)
  serversRef.current = servers
  useEffect(() => {
    if (!navigationKey) return undefined
    return installNotificationResponseRouting({
      applyIncomingLink: (path) => useAppStore.getState().applyIncomingLink(path),
      navigate: (path) => {
        const to = path as Parameters<typeof router.navigate>[0]
        // The Android tap comes as a link, which the router already takes this way.
        if (isFailedCallCamera(path)) router.dismissTo(to)
        else router.navigate(to)
      },
      isKnownHub: (origin) => serversRef.current.some((s) => sameHubOrigin(s.serverUrl, origin)),
      openExternal: (url) => {
        Linking.openURL(url).catch((e: unknown) => {
          log.warn('notifications', 'external link did not open', { error: e instanceof Error ? e.message : String(e) })
        })
      },
    })
  }, [navigationKey])
  return null
}
