/**
 * LandingRoute — executes a `/landing/<appId>?t=<kind>:<value>` link (`landing-target.ts`, planning#1440): waits for
 * the app catalog like any cold link, then opens the app at the target, or without it, or on the Viewer home.
 */
import React, { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useGlobalSearchParams, useRouter } from 'expo-router'

import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppCatalog } from '../data/use-apps.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { catalogToOpen } from './app-catalog.js'
import { LAUNCH_COVER_MAX_MS } from './app-launch.js'
import { useAppStore } from './app-store.js'
import { landingDecision, LANDING_TARGET_PARAM } from './landing-target.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'

function firstValue(value: string | readonly string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null
}

export function LandingRoute(): React.JSX.Element {
  const params = useGlobalSearchParams<Record<string, string | string[]>>()
  const appId = firstValue(params.appId) ?? ''
  const target = firstValue(params[LANDING_TARGET_PARAM])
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
  const decision = landingDecision(catalog, appId, target, { connection: state, waitedOut })
  const handled = useRef(false)
  useEffect(() => {
    if (decision.kind === 'wait' || handled.current) return
    handled.current = true
    if (decision.refusal !== undefined) log.warn('landing', 'link not landed as asked', { reason: decision.refusal, appId, target })
    if (decision.kind === 'plugin') {
      useAppStore.getState().open({ appId }, decision.entryPath)
      router.replace(VIEWER_HOME_ROUTE)
    } else {
      router.replace(decision.kind === 'native' ? decision.route : VIEWER_HOME_ROUTE)
    }
  }, [decision, appId, target, router])
  return <View style={{ flex: 1, backgroundColor: colors.background }} />
}
