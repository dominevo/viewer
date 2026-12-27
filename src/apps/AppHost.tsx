/**
 * AppHost — what the shell does around the active app: the launch resolution (which app opens, once per session, after the
 * device settings are read and — for an embedded app — after the list has answered), the launch cover while that is
 * decided, `ServerSwitchLoader`, and following the active server. The frames themselves are `AppFrames`, a layer of the
 * active-app base screen. (The shell's rail and sheet are `ShellLayout`'s.)
 *
 * Which apps exist is the hub's answer (`apps.listApps`); nothing here names one.
 */
import React, { useEffect, useRef } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { log } from '../lib/logger.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { catalogToOpen, findApp, hubAnswer, nativeRouteOf } from './app-catalog.js'
import { type AppId, DEFAULT_APP, LAUNCH_COVER_MAX_MS, launchCoversViewer, launchResolvable, offeredLaunchPreferences, resolveLaunchApp, resolveSwitchApp, switchResolvable, wantedOf } from './app-launch.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { useAppStore } from './app-store.js'
import { effectiveAppId, isOnRoute, isShellScreenPath, launchRestoreRoute } from './native-route.js'
import { applyServerChange } from './server-transition.js'
import { ServerSwitchLoader } from './ServerSwitchLoader.js'

export function AppHost(): React.JSX.Element {
  const { colors } = useTheme()
  const { server } = useServer()
  const router = useRouter()
  const pathname = usePathname()
  const initialPathname = useRef(pathname)
  const wantedNative = useRef<AppId>(null)
  const restoreChecked = useRef(false)
  const pendingRoute = useRef<string | null>(null)
  // `listed` may be the list kept on the phone; `catalog` is the hub's own answer, which alone can say an app is gone.
  const { catalog: listed } = useAppCatalog()
  const catalog = hubAnswer(listed)
  const { state: connection } = useConnection()
  const hydrated = useAppStore((s) => s.hydrated)
  const settled = useAppStore((s) => s.launchSettled)
  const preference = useAppStore((s) => s.launchPreference)
  const lastApp = useAppStore((s) => s.lastApp)
  const active = useAppStore((s) => s.active)
  const carried = useAppStore((s) => s.carried)
  const lastAppByServer = useAppStore((s) => s.lastAppByServer)

  // Idempotent: `prefs-warmup` already started it before the first render.
  useEffect(() => {
    void useAppStore.getState().hydrate()
  }, [])

  // Another server is another session: leave the embedded app, resolve afresh.
  const serverId = server?.id ?? null
  const previous = useRef(serverId)
  useEffect(() => {
    const from = previous.current
    previous.current = serverId
    applyServerChange(from, serverId)
  }, [serverId])
  useEffect(() => {
    useAppStore.getState().setServerId(serverId)
  }, [serverId])

  // Launch resolution: once, when it can be decided. After a server switch the same app stays when
  // the new server offers it, else that server's last app, else the launch default.
  useEffect(() => {
    if (!hydrated || settled) return
    // An app whose bundle the phone holds opens from the saved list, without waiting for the hub (planning#909).
    const known = catalogToOpen(listed, carried === null ? wantedOf(preference, lastApp) : carried.appId)
    const fallback = resolveLaunchApp(preference, lastApp, known)
    // A native-route app is on screen by its ROUTE: the store holds only a framed app (or the Viewer).
    const settle = (launched: AppId): void => {
      // The admin UI frames the Viewer alone: whatever was used last or preferred, no other app (planning#1055).
      const app = isAdminFrame() ? null : launched
      const entry = app === null ? undefined : findApp(known, app)?.app.entry
      const native = entry !== undefined && nativeRouteOf(entry) !== null
      wantedNative.current = native ? app : null
      useAppStore.getState().settleLaunch(native ? null : app)
    }
    if (carried === null) {
      if (launchResolvable(preference, lastApp, known)) settle(fallback)
      return
    }
    if (!switchResolvable(carried.appId, known)) return
    const remembered = serverId === null ? undefined : lastAppByServer[serverId]
    settle(resolveSwitchApp({ previous: carried.appId, remembered, catalog: known, fallback }))
  }, [hydrated, settled, preference, lastApp, listed, carried, serverId, lastAppByServer])

  // A stored preference the hub no longer offers (a legacy bare id) goes back to "last used".
  // Note: a failed listApps at boot settles the launch to the Viewer for the session.
  useEffect(() => {
    if (catalog.status === 'answered' && !offeredLaunchPreferences(catalog).includes(preference)) {
      useAppStore.getState().setLaunchPreference('last')
    }
  }, [catalog, preference])

  // The app on screen is gone from an ANSWERED list (the session lost it): back to the shell.
  const activeId = active.appId
  useEffect(() => {
    if (activeId !== null && catalog.status === 'answered' && findApp(catalog, activeId) === null) {
      useAppStore.getState().open({ appId: null })
    }
  }, [activeId, catalog])

  // The wanted native-route app opens its route ONCE, when an ANSWERED list holds it — also when the
  // answer came after the launch cover gave up. A route the user already moved to is never overridden.
  useEffect(() => {
    if (!hydrated || !settled || catalog.status !== 'answered' || restoreChecked.current) return
    restoreChecked.current = true
    const wanted = isAdminFrame()
      ? null
      : (wantedNative.current ?? (carried === null ? resolveLaunchApp(preference, lastApp, catalog) : null))
    const route = launchRestoreRoute({ catalog, wanted, pathname, initialPathname: initialPathname.current })
    if (route === null) return
    pendingRoute.current = route
    router.replace(route)
  }, [hydrated, settled, catalog, carried, preference, lastApp, pathname, router])

  // Which app was used last follows the route (back gesture included), once the launch is spent.
  useEffect(() => {
    if (!hydrated || !settled || catalog.status !== 'answered' || !restoreChecked.current || activeId !== null) return
    if (isShellScreenPath(pathname)) return
    if (pendingRoute.current !== null) {
      if (!isOnRoute(pathname, pendingRoute.current)) return
      pendingRoute.current = null
    }
    useAppStore.getState().remember(effectiveAppId(catalog, null, pathname))
  }, [hydrated, settled, catalog, pathname, activeId])

  const covered = launchCoversViewer({ hydrated, settled, preference, lastApp, connection })

  // The cover is bounded: a hub that never answers opens the Viewer instead of a loader that never ends.
  useEffect(() => {
    if (!covered) return undefined
    const timer = setTimeout(() => {
      log.warn('apps', 'launch gave up waiting for the designated app; opening the Viewer', { waitedMs: LAUNCH_COVER_MAX_MS })
      useAppStore.getState().settleLaunch(DEFAULT_APP)
    }, LAUNCH_COVER_MAX_MS)
    return () => clearTimeout(timer)
  }, [covered])

  return (
    <>
      {covered ? (
        <View style={[styles.overlay, styles.loader, { backgroundColor: colors.background }]} testID="launch-loader" accessibilityRole="progressbar">
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : null}
      <ServerSwitchLoader />
    </>
  )
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 40 },
  loader: { alignItems: 'center', justifyContent: 'center' },
})
