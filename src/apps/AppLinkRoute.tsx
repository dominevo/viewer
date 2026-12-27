/**
 * AppLinkRoute — executes a `/apps/<appId>?…` link (`app-launch-link.ts`): opens the app at the query and leaves
 * the Viewer on its home underneath, exactly as `MediaPluginGate` does for a `/media` link.
 */
import React, { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useGlobalSearchParams, useRouter } from 'expo-router'

import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { catalogToOpen } from './app-catalog.js'
import { appLinkDecision, type LaunchParams } from './app-launch-link.js'
import { LAUNCH_COVER_MAX_MS } from './app-launch.js'
import { useAppStore } from './app-store.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'

function firstValue(value: string | readonly string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

export function AppLinkRoute(): React.JSX.Element {
  const { appId: rawId, ...query } = useGlobalSearchParams<Record<string, string | string[]>>()
  const appId = firstValue(rawId)
  const params: LaunchParams = Object.fromEntries(Object.entries(query).map(([key, value]) => [key, firstValue(value)]))
  const { catalog: listed } = useAppCatalog()
  // A link opens an app the saved list holds; that it is NOT there, only the hub can say.
  const catalog = catalogToOpen(listed, appId)
  const router = useRouter()
  const { colors } = useTheme()
  const { state } = useConnection()
  const [waitedOut, setWaitedOut] = useState(false)
  const pending = catalog.status === 'pending'
  useEffect(() => {
    if (!pending || state === 'disconnected') return undefined
    const timer = setTimeout(() => setWaitedOut(true), LAUNCH_COVER_MAX_MS)
    return () => clearTimeout(timer)
  }, [pending, state])
  const decision = appLinkDecision(catalog, appId, params, { connection: state, waitedOut })
  const handled = useRef(false)
  useEffect(() => {
    if (decision.kind === 'wait' || handled.current) return
    handled.current = true
    if (decision.kind === 'open') useAppStore.getState().open({ appId }, decision.entryPath)
    router.replace(VIEWER_HOME_ROUTE)
  }, [decision, appId, router])
  return <View style={{ flex: 1, backgroundColor: colors.background }} />
}
