/**
 * AppHost — mounts the framed app over the viewer, and settles which app opens at launch.
 * (The shell's rail and sheet are `ShellLayout`'s.)
 *
 * The viewer stays mounted underneath: its navigation and bottom bar are simply
 * covered while an embedded app is on screen. Which apps exist is the hub's answer (`apps.listApps`); nothing here
 * names one. The launch resolution runs once per session, after the device
 * settings are read and — when the wanted app is an embedded one — after the
 * list has answered.
 */
import React, { lazy, Suspense, useEffect, useRef } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { log } from '../lib/logger.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { findApp, isWebApp, nativeRouteOf } from './app-catalog.js'
import { type AppId, DEFAULT_APP, LAUNCH_COVER_MAX_MS, launchCoversViewer, launchResolvable, offeredLaunchPreferences, resolveLaunchApp, resolveSwitchApp, switchResolvable } from './app-launch.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { useAppStore } from './app-store.js'
import { effectiveAppId, isOnRoute, isShellScreenPath, launchRestoreRoute } from './native-route.js'
import { webStripHeight } from './shell-model.js'
import { useShellRailShown } from './use-shell.js'
import { usePluginChrome } from '../plugins/plugin-chrome.js'
import { EmbeddedApp } from './EmbeddedApp.js'
import { useKeptFrame } from './use-kept-frame.js'
import { applyServerChange } from './server-transition.js'
import { ServerSwitchLoader } from './ServerSwitchLoader.js'

// A plugin app is the only reason the host module set (video, navigation, …) is evaluated: load it on first use.
const PluginAppFrame = lazy(async () => ({ default: (await import('../plugins/PluginAppFrame.js')).PluginAppFrame }))

export function AppHost(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const { server } = useServer()
  const router = useRouter()
  const pathname = usePathname()
  const initialPathname = useRef(pathname)
  const wantedNative = useRef<AppId>(null)
  const restoreChecked = useRef(false)
  const pendingRoute = useRef<string | null>(null)
  const { catalog } = useAppCatalog()
  const { state: connection } = useConnection()
  const hydrated = useAppStore((s) => s.hydrated)
  const settled = useAppStore((s) => s.launchSettled)
  const preference = useAppStore((s) => s.launchPreference)
  const lastApp = useAppStore((s) => s.lastApp)
  const active = useAppStore((s) => s.active)
  const entryPath = useAppStore((s) => s.entryPath)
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
    const fallback = resolveLaunchApp(preference, lastApp, catalog)
    // A native-route app is on screen by its ROUTE: the store holds only a framed app (or the Viewer).
    const settle = (launched: AppId): void => {
      // The admin UI frames the Viewer alone: whatever was used last or preferred, no other app (planning#1055).
      const app = isAdminFrame() ? null : launched
      const entry = app === null ? undefined : findApp(catalog, app)?.app.entry
      const native = entry !== undefined && nativeRouteOf(entry) !== null
      wantedNative.current = native ? app : null
      useAppStore.getState().settleLaunch(native ? null : app)
    }
    if (carried === null) {
      if (launchResolvable(preference, lastApp, catalog)) settle(fallback)
      return
    }
    if (!switchResolvable(carried.appId, catalog)) return
    const remembered = serverId === null ? undefined : lastAppByServer[serverId]
    settle(resolveSwitchApp({ previous: carried.appId, remembered, catalog, fallback }))
  }, [hydrated, settled, preference, lastApp, catalog, carried, serverId, lastAppByServer])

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

  // A shell page (General settings, a server's Settings) is drawn over the framed app: the app stays mounted, hidden.
  const overShell = isShellScreenPath(pathname)
  const info = activeId === null ? null : findApp(catalog, activeId)
  const plugin = info !== null && info.app.entry.kind === 'rn-plugin' ? { ...info, app: { ...info.app, entry: info.app.entry } } : null
  // One plugin frame an app asked to keep stays mounted, hidden, behind the app on screen (`use-kept-frame.ts`).
  const freshEntry = entryPath !== null && entryPath !== '/'
  const { slot, release: releaseKept } = useKeptFrame(activeId, freshEntry, serverId)
  const keptInfo = slot.kept === null || slot.kept === activeId ? null : findApp(catalog, slot.kept)
  const keptPlugin = keptInfo !== null && keptInfo.app.entry.kind === 'rn-plugin' ? { ...keptInfo, app: { ...keptInfo.app, entry: keptInfo.app.entry } } : null
  // The kept frame first, the visible one after it: the visible frame draws over it.
  const pluginFrames = [
    ...(keptPlugin === null ? [] : [{ info: keptPlugin, visible: false }]),
    ...(plugin === null ? [] : [{ info: plugin, visible: !overShell }]),
  ]
  useEffect(() => {
    if (slot.kept !== null && catalog.status === 'answered' && keptPlugin === null && slot.kept !== activeId) releaseKept()
  }, [slot.kept, catalog.status, keptPlugin, activeId, releaseKept])
  const framed = plugin === null && isWebApp(info)
  // The frame draws the web strip over every web app; the app starts right below it.
  const railShown = useShellRailShown()
  const belowStrip = webStripHeight({ topInset: useSafeAreaInsets().top, railShown })
  // A plugin that asked for the whole window (a user's fullscreen) covers the strip's place.
  const chrome = usePluginChrome()
  // A plugin's own title, Back and actions are IN the strip (planning#964): nothing sits below it.
  const pluginTop = chrome.kind === 'strip' ? belowStrip : 0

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
      {framed ? (
        <View style={[styles.overlay, { top: belowStrip, backgroundColor: colors.background }, overShell ? styles.keptHidden : null]}
          pointerEvents={overShell ? 'none' : 'auto'}
          testID="app-host-frame">
          <EmbeddedApp key={info.app.id} info={info} title={t(info.app.label.key, { defaultValue: info.app.label.fallback })} />
        </View>
      ) : null}
      {pluginFrames.map(({ info: frame, visible }) => (
        <View
          key={`${frame.app.id}:${String(slot.epoch)}`}
          style={visible ? [styles.overlay, { top: pluginTop, backgroundColor: colors.background }] : [styles.overlay, styles.keptHidden]}
          pointerEvents={visible ? 'auto' : 'none'}
          testID={visible ? 'app-host-plugin' : 'app-host-plugin-kept'}
        >
          <Suspense fallback={visible ? <ActivityIndicator color={colors.primary} /> : null}>
            <PluginAppFrame
              info={frame}
              visible={visible}
              {...(visible ? { initialPath: entryPath ?? '/' } : {})}
              title={t(frame.app.label.key, { defaultValue: frame.app.label.fallback })}
            />
          </Suspense>
        </View>
      ))}
      <ServerSwitchLoader />
    </>
  )
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 40 },
  keptHidden: { display: 'none' },
  loader: { alignItems: 'center', justifyContent: 'center' },
})
