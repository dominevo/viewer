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
import { useActiveServerId } from '../store/server-scope.js'
import { useTheme } from '../theme/theme-provider.js'
import { catalogToOpen } from './app-catalog.js'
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

/** One gate per hub: a switch remounts it, so the new hub's first catalog is waited for and its own entry kind applies. */
export function NativeAppLinkGate(props: NativeAppLinkGateProps): React.JSX.Element {
  return <HubNativeAppLinkGate key={useActiveServerId() ?? ''} {...props} />
}

function HubNativeAppLinkGate({ appId, children }: NativeAppLinkGateProps): React.JSX.Element {
  const { catalog: listed } = useAppCatalog()
  // A link opens an app the saved list holds; that it is NOT there, only the hub can say.
  const catalog = catalogToOpen(listed, appId)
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
  const kind = latchedNative.current ? 'native' : live.kind
  const entryPath = live.kind === 'plugin' ? live.entryPath : null
  const opened = useRef(false)
  useEffect(() => {
    if (kind === 'native') {
      if (!latchedNative.current && pending) log.warn('native-app-link', 'catalog not loaded in time: the built-in screen is shown', { appId, target })
      latchedNative.current = true
      return
    }
    if (kind !== 'plugin' || entryPath === null || opened.current) return
    opened.current = true
    useAppStore.getState().open({ appId }, entryPath)
    router.replace(VIEWER_HOME_ROUTE)
  }, [kind, entryPath, pending, appId, target, router])
  if (kind === 'native') return <>{children}</>
  return <View style={{ flex: 1, backgroundColor: colors.background }} />
}
