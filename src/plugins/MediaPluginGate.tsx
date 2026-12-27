/**
 * MediaPluginGate — wraps the `/media` route group. When the hub declares Media as an `rn-plugin`,
 * a link into `/media/...` opens the plugin app on the mapped sub-path and leaves the viewer on its
 * home; otherwise (native route, catalog unknown) the route renders as it always did.
 */
import React, { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router'

import { useAppStore } from '../apps/app-store.js'
import { catalogToOpen } from '../apps/app-catalog.js'
import { LAUNCH_COVER_MAX_MS } from '../apps/app-launch.js'
import { VIEWER_HOME_ROUTE } from '../apps/native-route.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { MEDIA_APP_ID, mediaDeepLinkDecision } from './media-deep-link.js'

export function MediaPluginGate({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const { catalog: listed } = useAppCatalog()
  // The saved list opens the bundle at once; that Media is NOT a bundle, only the hub can say.
  const catalog = catalogToOpen(listed, MEDIA_APP_ID)
  const pathname = usePathname()
  const { season } = useGlobalSearchParams<{ season?: string }>()
  const router = useRouter()
  const { colors } = useTheme()
  const { state } = useConnection()
  const connected = state === 'connected'
  // The catalog answers only over a live connection; give it the launch cover's bounded wait, then render the native route.
  const [waitedOut, setWaitedOut] = useState(false)
  const pending = catalog.status === 'pending'
  useEffect(() => {
    if (!pending || !connected) return undefined
    const timer = setTimeout(() => setWaitedOut(true), LAUNCH_COVER_MAX_MS)
    return () => clearTimeout(timer)
  }, [pending, connected])
  const decision = mediaDeepLinkDecision(catalog, pathname, season, { connected, waitedOut })
  const opened = useRef(false)
  useEffect(() => {
    if (decision.kind !== 'plugin' || opened.current) return
    opened.current = true
    useAppStore.getState().open({ appId: decision.appId }, decision.initialPath)
    router.replace(VIEWER_HOME_ROUTE)
  }, [decision, router])
  if (decision.kind === 'native') return <>{children}</>
  return <View style={{ flex: 1, backgroundColor: colors.background }} />
}
