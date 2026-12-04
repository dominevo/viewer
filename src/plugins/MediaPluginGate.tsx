/**
 * MediaPluginGate — wraps the `/media` route group. When the hub declares Media as an `rn-plugin`,
 * a link into `/media/...` opens the plugin app on the mapped sub-path and leaves the viewer on its
 * home; otherwise (native route, catalog unknown) the route renders as it always did.
 */
import React, { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { useGlobalSearchParams, usePathname, useRouter } from 'expo-router'

import { useAppStore } from '../apps/app-store.js'
import { VIEWER_HOME_ROUTE } from '../apps/native-route.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { mediaDeepLinkDecision } from './media-deep-link.js'

export function MediaPluginGate({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const { catalog } = useAppCatalog()
  const pathname = usePathname()
  const { season } = useGlobalSearchParams<{ season?: string }>()
  const router = useRouter()
  const { colors } = useTheme()
  const decision = mediaDeepLinkDecision(catalog, pathname, season)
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
