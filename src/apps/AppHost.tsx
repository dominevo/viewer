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
import React, { useEffect, useRef } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { log } from '../lib/logger.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { findApp, isHostedEntry, nativeRouteOf } from './app-catalog.js'
import { DEFAULT_APP, LAUNCH_COVER_MAX_MS, launchCoversViewer, launchResolvable, offeredLaunchPreferences, resolveLaunchApp, resolveSwitchApp, switchResolvable } from './app-launch.js'
import { useAppStore } from './app-store.js'
import { EmbeddedApp } from './EmbeddedApp.js'
import { applyServerChange } from './server-transition.js'
import { ServerSwitchLoader } from './ServerSwitchLoader.js'

export function AppHost(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const { server } = useServer()
  const router = useRouter()
  const { catalog } = useAppCatalog()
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
    const fallback = resolveLaunchApp(preference, lastApp, catalog)
    if (carried === null) {
      if (launchResolvable(preference, lastApp, catalog)) useAppStore.getState().settleLaunch(fallback)
      return
    }
    if (!switchResolvable(carried.appId, catalog)) return
    const remembered = serverId === null ? undefined : lastAppByServer[serverId]
    useAppStore.getState().settleLaunch(resolveSwitchApp({ previous: carried.appId, remembered, catalog, fallback }))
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

  const info = activeId === null ? null : findApp(catalog, activeId)
  const framed = info !== null && info.app.entry.kind !== 'native' && !isHostedEntry(info.app.entry)

  // A launch that settles on a native-route app (the last one used) opens its route once.
  const nativeRoute = info === null ? null : nativeRouteOf(info.app.entry)
  const openedAtLaunch = useRef(false)
  useEffect(() => {
    if (!settled || openedAtLaunch.current) return
    openedAtLaunch.current = true
    if (nativeRoute !== null) router.replace(nativeRoute)
  }, [settled, nativeRoute, router])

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
        <View style={[styles.overlay, { backgroundColor: colors.background }]} testID="app-host-frame">
          <EmbeddedApp key={info.app.id} info={info} title={t(info.app.label.key, { defaultValue: info.app.label.fallback })} />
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
