/**
 * AppHost — what the shell does around the active app: the launch resolution (which app opens, once per session, after the
 * device settings are read and — for an embedded app — after the list has answered), the launch cover while that is
 * decided, `ServerSwitchLoader`, and following the active server. The frames themselves are `AppFrames`, a layer of the
 * active-app base screen. (The shell's rail and sheet are `ShellLayout`'s.)
 *
 * Which apps exist is the hub's answer (`apps.listApps`); nothing here names one.
 */
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native'
import { usePathname, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { log } from '../lib/logger.js'
import { useNotice } from '../components/ui/confirm.js'
import { useAppCatalog } from '../data/use-apps.js'
import { phoneBuilds } from '../plugins/phone-builds.js'
import { pluginRefOf } from '../plugins/plugin-ref.js'
import { useTheme } from '../theme/theme-provider.js'
import { appEndings } from './app-endings.js'
import { catalogToOpen, findApp, hubAnswer, nativeRouteOf } from './app-catalog.js'
import { type AppId, DEFAULT_APP, LAUNCH_COVER_MAX_MS, launchCoversViewer, launchResolvable, offeredLaunchPreferences, resolveLaunchApp, resolveSwitchApp, switchResolvable, wantedOf } from './app-launch.js'
import { isAdminFrame } from '../shell/admin-frame.js'
import { useAppStore } from './app-store.js'
import { effectiveAppId, isOnRoute, isShellScreenPath, launchRestoreRoute } from './native-route.js'
import { applyServerChange } from './server-transition.js'
import { ServerSwitchLoader } from './ServerSwitchLoader.js'
import { usePlaceKeeper } from './use-place-session.js'
import { useViewerAside } from './use-viewer-aside.js'
import { useViewerSection } from './use-viewer-section.js'

export function AppHost(): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const notice = useNotice()
  const { server } = useServer()
  const router = useRouter()
  const pathname = usePathname()
  const initialPathname = useRef(pathname)
  const wantedNative = useRef<AppId>(null)
  const restoreChecked = useRef(false)
  const pendingRoute = useRef<string | null>(null)
  /** Where the route of the wanted native app was asked from. */
  const replacedFrom = useRef<string | null>(null)
  /** The Viewer stands in for an app that did not open by itself: the opens counted then. Until a person opens something it is not "used last". */
  const asideAt = useRef<number | null>(null)
  // `listed` may be the list kept on the phone; `catalog` is the hub's own answer, which alone can say an app is gone.
  const { catalog: listed } = useAppCatalog()
  const catalog = hubAnswer(listed)
  const { state: connection } = useConnection()
  const hydrated = useAppStore((s) => s.hydrated)
  const settled = useAppStore((s) => s.launchSettled)
  const routed = useAppStore((s) => s.launchRouted)
  const preference = useAppStore((s) => s.launchPreference)
  const lastApp = useAppStore((s) => s.lastApp)
  const active = useAppStore((s) => s.active)
  const carried = useAppStore((s) => s.carried)
  const lastAppByServer = useAppStore((s) => s.lastAppByServer)

  // Where the person was in each app is read now, before the launch has picked the app that needs it.
  usePlaceKeeper()

  // Idempotent: `prefs-warmup` already started it before the first render.
  useEffect(() => {
    void useAppStore.getState().hydrate()
  }, [])

  // Every run looks at how the last one ended, whatever opens in it.
  useEffect(() => {
    if (Platform.OS !== 'web') void appEndings().begin()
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
    if (!hydrated || settled) return undefined
    let current = true
    // An app whose bundle the phone holds opens from the saved list, without waiting for the hub (planning#909).
    const known = catalogToOpen(listed, carried === null ? wantedOf(preference, lastApp) : carried.appId)
    const fallback = resolveLaunchApp(preference, lastApp, known)
    // A native-route app is on screen by its ROUTE: the store holds only a framed app (or the Viewer).
    const open = (launched: AppId): void => {
      // The admin UI frames the Viewer alone: whatever was used last or preferred, no other app (planning#1055).
      const app = isAdminFrame() ? null : launched
      const entry = app === null ? undefined : findApp(known, app)?.app.entry
      const native = entry !== undefined && nativeRouteOf(entry) !== null
      wantedNative.current = native ? app : null
      useAppStore.getState().settleLaunch(native ? null : app)
    }
    // On a phone an app whose last opening never finished does not open by itself: it may have taken the whole app with
    // it, and opening it again at every start would lock the person out (`held-builds.ts`). Nor does one that was on
    // screen at two bad endings in a row (`app-endings.ts`), nor one of which only a withdrawn build is left. The Viewer opens instead, which does not make it the app used last.
    const settle = (launched: AppId): void => {
      const info = launched === null ? null : findApp(known, launched)
      if (Platform.OS === 'web' || info === null || info.app.entry.kind !== 'rn-plugin' || isAdminFrame() || serverId === null) {
        open(launched)
        return
      }
      const { label, entry } = info.app
      const { family, formerly, build, identified, withdrawn } = pluginRefOf({ hubId: serverId, addonId: info.addonId, appId: info.app.id, entry, assets: info.assets, platform: Platform.OS, serverUrl: '', token: null })
      const held = phoneBuilds()
      void held.rehome(formerly, family)
        .then(async () => {
          const listedBuild = identified ? build : null
          if (!(await held.mayOpenByItself(family, listedBuild, withdrawn))) return (await held.onlyWithdrawn(family, listedBuild, withdrawn)) ? 'withdrawn' : 'unfinished'
          // A change of server is no launch.
          return carried === null && (await appEndings().tooMany(family)) ? 'endings' : null
        })
        // Nothing was wrong with the last opening of a withdrawn app: the Viewer opens and no notice claims it.
        .then(async (why) => ({ why, tell: why !== null && why !== 'withdrawn' && (await appEndings().toTell(family)) }))
        .then(({ why, tell }) => {
          if (!current || useAppStore.getState().launchSettled) return
          if (why !== null) asideAt.current = useAppStore.getState().launchSeq
          open(why === null ? launched : DEFAULT_APP)
          if (why === null) return
          log.warn('apps', 'an app was not opened at launch', { app: launched, family, why })
          if (!tell) return
          const name = t(label.key, { defaultValue: label.fallback })
          notice({ title: t('v2.apps.notOpenedTitle', { name }), message: t(why === 'endings' ? 'v2.apps.notOpenedAfterEndings' : 'v2.apps.notOpenedAtLaunch', { name }) })
        })
    }
    const cancel = (): void => {
      current = false
    }
    if (carried === null) {
      if (launchResolvable(preference, lastApp, known)) settle(fallback)
      return cancel
    }
    if (!switchResolvable(carried.appId, known)) return undefined
    const remembered = serverId === null ? undefined : lastAppByServer[serverId]
    settle(resolveSwitchApp({ previous: carried.appId, remembered, catalog: known, fallback }))
    return cancel
  }, [hydrated, settled, preference, lastApp, listed, carried, serverId, lastAppByServer, t, notice])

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

  useViewerAside()

  // A launch that wants the Viewer is known without the hub; any other once its answer said it opens no route.
  const [noNativeRoute, setNoNativeRoute] = useState(false)
  const wantsViewer = hydrated && settled && carried === null && wantedOf(preference, lastApp) === null
  const sectionDone = useViewerSection({ noNativeApp: noNativeRoute || wantsViewer, covered: !settled || activeId !== null })

  // The wanted native-route app opens its route ONCE, when an ANSWERED list holds it — also when the
  // answer came after the launch cover gave up. A route the user already moved to is never overridden.
  useEffect(() => {
    if (!hydrated || !settled || catalog.status !== 'answered' || restoreChecked.current) return
    restoreChecked.current = true
    const wanted = isAdminFrame()
      ? null
      : (wantedNative.current ?? (carried === null ? resolveLaunchApp(preference, lastApp, catalog) : null))
    const route = launchRestoreRoute({ catalog, wanted, pathname, initialPathname: initialPathname.current })
    if (route === null) {
      setNoNativeRoute(true)
      return
    }
    pendingRoute.current = route
    replacedFrom.current = pathname
    router.replace(route)
  }, [hydrated, settled, catalog, carried, preference, lastApp, pathname, router])

  // The launch's own navigation is over once the route has moved, not when it was asked for: a page opened over it before
  // that (the setup of the phone) would be the one replaced.
  useEffect(() => {
    if (!hydrated || !settled || routed) return
    const nativeUndecided = !restoreChecked.current && (!wantsViewer || wantedNative.current !== null)
    const moving = replacedFrom.current !== null ? pathname === replacedFrom.current : nativeUndecided || !sectionDone
    // Nothing moves under a framed app.
    if (activeId === null && moving) return
    useAppStore.getState().markLaunchRouted()
  }, [hydrated, settled, routed, catalog, wantsViewer, sectionDone, activeId, pathname])

  // Bounded like the cover: a hub that never says which apps it has does not hold back what waits for the launch.
  useEffect(() => {
    if (!settled || routed) return undefined
    const timer = setTimeout(() => {
      log.warn('apps', 'the launch gave up waiting for its own page', { waitedMs: LAUNCH_COVER_MAX_MS })
      useAppStore.getState().markLaunchRouted()
    }, LAUNCH_COVER_MAX_MS)
    return () => clearTimeout(timer)
  }, [settled, routed])

  // Which app was used last follows the route (back gesture included), once the launch is spent.
  useEffect(() => {
    if (!hydrated || !settled || catalog.status !== 'answered' || !restoreChecked.current || activeId !== null) return
    if (isShellScreenPath(pathname)) return
    if (pendingRoute.current !== null) {
      if (!isOnRoute(pathname, pendingRoute.current)) return
      pendingRoute.current = null
    }
    const { launchSeq, remember } = useAppStore.getState()
    const used = effectiveAppId(catalog, null, pathname)
    if (used === null && asideAt.current === launchSeq) return
    asideAt.current = null
    remember(used)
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
