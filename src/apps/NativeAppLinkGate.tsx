/**
 * NativeAppLinkGate — wraps the route of an app that is moving from a built-in screen to an `rn-plugin` bundle
 * (`/calendar`, `/intercom`; planning#1475). When the hub declares the app as a bundle, a link here opens the bundle at the
 * link's `target` and leaves the Viewer on its home; otherwise the built-in screen renders as it always did. A cold start
 * waits (bounded) for the catalog; once the built-in screen is shown it stays for this mount, never yanked by a late answer.
 */
import React, { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { useGlobalSearchParams, useRouter } from 'expo-router'

import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppCatalog } from '../data/use-apps.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { LAUNCH_COVER_MAX_MS } from './app-launch.js'
import { useAppStore } from './app-store.js'
import { NATIVE_TARGET_PARAM } from './landing-target.js'
import { nativeAppLinkDecision } from './native-app-link.js'
import { VIEWER_HOME_ROUTE } from './native-route.js'

export interface NativeAppLinkGateProps {
  /** The app id the hub's catalog uses (`calendar`, `intercom`). */
  readonly appId: string
  readonly children: React.ReactNode
}

export function NativeAppLinkGate({ appId, children }: NativeAppLinkGateProps): React.JSX.Element {
  const { catalog } = useAppCatalog()
  const params = useGlobalSearchParams<Record<string, string | string[]>>()
  const raw = params[NATIVE_TARGET_PARAM]
  const target = (Array.isArray(raw) ? raw[0] : raw) ?? null
  const router = useRouter()
  const { colors } = useTheme()
  const { state } = useConnection()
  const connected = state !== 'disconnected'
  const [waitedOut, setWaitedOut] = useState(false)
  const pending = catalog.status === 'pending'
  useEffect(() => {
    if (!pending || !connected) return undefined
    const timer = setTimeout(() => setWaitedOut(true), LAUNCH_COVER_MAX_MS)
    return () => clearTimeout(timer)
  }, [pending, connected])
  const latchedNative = useRef(false)
  const live = nativeAppLinkDecision(catalog, appId, target, { connected, waitedOut })
  const decision = latchedNative.current ? { kind: 'native' as const } : live
  const opened = useRef(false)
  useEffect(() => {
    if (decision.kind === 'native') {
      latchedNative.current = true
      if (pending) log.warn('native-app-link', 'catalog not loaded in time: the built-in screen is shown', { appId, target })
      return
    }
    if (decision.kind !== 'plugin' || opened.current) return
    opened.current = true
    useAppStore.getState().open({ appId }, decision.entryPath)
    router.replace(VIEWER_HOME_ROUTE)
  }, [decision, pending, appId, target, router])
  if (decision.kind === 'native') return <>{children}</>
  return <View style={{ flex: 1, backgroundColor: colors.background }} />
}
