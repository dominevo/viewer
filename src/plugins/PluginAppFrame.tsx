/**
 * PluginAppFrame — runs an `rn-plugin` app inside the shell. A plugin that declares nothing wears the
 * same strip a framed app gets (drawn by the shell frame) and fills everything below it; one that
 * declares a header through the kit (`kit-shell.ts`) gets the normal shell top bar instead, drawn
 * HERE at the top of the frame (`plugin-chrome.ts` decides), and one that asks for the whole window gets no bar. The frame
 * downloads (or reads from the cache) the bundle, evaluates it against the host registry and mounts its root component in
 * its own navigation tree. On a phone an app that is open is never replaced: a newer build waits for the next start
 * (`held-builds.ts`). A bundle that fails never takes the app down: every outcome has a screen here.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AppState, Platform, StyleSheet, View } from 'react-native'
import { NavigationIndependentTree } from '@react-navigation/native'
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useAppStore } from '../apps/app-store.js'
import { createPlaceTrial } from '../apps/place-trial.js'
import { usePlaceSession } from '../apps/use-place-session.js'
import { useAppOnScreen } from '../apps/use-app-on-screen.js'
import { useServer } from '../app/ServerProvider.js'
import type { AppInfo, RnPluginEntry } from '../apps/app-catalog.js'
import { frameController } from '../apps/frame-controller.js'
import { usePublishWebStrip } from '../apps/web-strip-store.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { frameLoadReason, returnLedger, type FrameLoadIdentity } from '../connection/return-ledger.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { log } from '../lib/logger.js'
import { TopInsetSpentContext, WindowInsetsContext } from '../navigation/shell-top-inset.js'
import { useTheme } from '../theme/theme-provider.js'
import { chromeSpendsTopInset, usePluginChrome } from './plugin-chrome.js'
import { loadedFromOf, useAppInfoStore } from '../apps/app-info-store.js'
import { runHostBack } from './host-back.js'
import { KitFrameContext } from './kit-frame.js'
import { KitLaunchContext } from './kit-launch.js'
import { NO_FRAME_LAUNCH, nextFrameLaunch } from '../apps/app-launch-link.js'
import { createFrameMediaDevice, type FrameMediaDevice } from './frame-media-device.js'
import { hostRequire } from './host-modules.js'
import { pluginCache } from './plugin-cache.js'
import { createSectionScope, SectionScopeContext } from './app-sections-scope.js'
import { createKitPlaceScope, KitPlaceContext, nextLinkLaunch } from './kit-place-scope.js'
import { PluginNavMemoryContext } from './remembering-navigation.js'
import { usePersonActs } from './person-acts.js'
import { fetchPluginText } from './plugin-download.js'
import { loadPlugin, type PluginLoad, type PluginLoaderDeps } from './plugin-loader.js'
import { pluginRefOf } from './plugin-ref.js'
import { phoneBuilds } from './phone-builds.js'
import { phoneSignatureCheck } from './phone-signature-check.js'
import { confirmBuild } from './confirm-build.js'
import { useAppLoadMeasures } from './app-load-measures.js'
import { sha256Hex } from './sha256.js'
import { verifyBuild } from './verify-build.js'
import { APPS_QUERY_SCOPE, fetchAppInfos } from '../data/use-apps.js'

export interface PluginAppFrameProps {
  readonly info: AppInfo & { readonly app: { readonly entry: RnPluginEntry } }
  readonly title: string
  /** The path inside the plugin to open on; the root of the app by default. */
  readonly initialPath?: string
  /** The app store's `launchSeq` of the navigation that opened this frame; a new value is a new launch even for equal params. */
  readonly launchSeq?: number
  /** `false` = a kept frame, mounted but hidden behind another app (host API 9): it drives no shell chrome and takes no Back. Default `true`. */
  readonly visible?: boolean
}

/** `unavailable`: there is nothing to load yet (no server address / hub id), so the frame must not wait forever. */
type State = { readonly status: 'loading' } | { readonly status: 'unavailable' } | PluginLoad

/** How long an app must stay up, on screen, after its first render to count as healthy (`HeldBuilds.proved`). */
export const APP_HEALTHY_AFTER_MS = 5_000

/** How the hub is reached: the address in use, the access token, and whether the connection is up. */
interface FrameReach {
  readonly serverUrl: string | null
  readonly token: string | null
  readonly connected: boolean
}

/** Whether a load that failed under `started` has a reason to be tried again under `now`. A connection that only went down is none. */
export function reachChanged(started: FrameReach | null, now: FrameReach): boolean {
  if (started === null) return false
  return started.serverUrl !== now.serverUrl || started.token !== now.token || (now.connected && !started.connected)
}

export function PluginAppFrame({ info, title, initialPath = '/', launchSeq = 0, visible = true }: PluginAppFrameProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { serverUrl } = useThumbAuth()
  const { token, server } = useServer()
  const queryClient = useQueryClient()
  const { controller, state: connection } = useConnection()
  const connected = connection === 'connected'
  const hubId = server?.id ?? null
  const entry = info.app.entry
  const places = usePlaceSession()
  const placesRef = useRef(places)
  useEffect(() => {
    placesRef.current = places
  }, [places])
  const [state, setState] = useState<State>({ status: 'loading' })
  // The app of this load crashed while rendering.
  const [broken, setBroken] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const ref = useMemo(
    () => (serverUrl === null || hubId === null ? null : pluginRefOf({ hubId, addonId: info.addonId, appId: info.app.id, entry, assets: info.assets, packageName: info.packageName, author: info.author, platform: Platform.OS, serverUrl, token })),
    [info.addonId, entry, info.assets, info.packageName, info.author, serverUrl, hubId, token],
  )

  // WHAT is loaded (hub, addon, asset, version, host API) is the load's identity. HOW it is fetched
  // (the route in use, the access token) is read when a load starts and never starts one: a renewed
  // token or another route to the same hub ran the bundle again and remounted the app (planning#1531).
  const named = ref === null ? null : `${ref.cacheKey}#${String(ref.hostApi)}`
  // On a phone the build the hub lists is not part of it: an app on screen is never replaced because a newer one
  // exists (planning#909). A browser has no copy waiting for a restart: it loads the listed build, as it always did.
  const onPhone = Platform.OS !== 'web'
  // A browser keeps what it loaded while the hub cannot say which build its file is.
  const lastNamed = useRef<{ readonly family: string; readonly key: string; readonly build: string } | null>(null)
  const keep = ref !== null && !ref.identified && lastNamed.current?.family === ref.family ? lastNamed.current : null
  const listedKey = keep?.key ?? named
  const loadKey = ref === null ? null : onPhone ? String(ref.family) : listedKey
  const latestRef = useRef(ref)
  useEffect(() => {
    latestRef.current = ref
    if (ref !== null && named !== null && ref.identified) lastNamed.current = { family: ref.family, key: named, build: ref.build }
  }, [ref, named])

  // How the hub was reached when the last load STARTED: what a failed load is compared against.
  const reachRef = useRef<FrameReach>({ serverUrl, token, connected })
  const controllerRef = useRef(controller)
  const startedWith = useRef<FrameReach | null>(null)
  const shownRef = useRef(visible)
  // What the app of the load under way holds of the phone's screen and outputs.
  const heldRef = useRef<FrameMediaDevice | null>(null)
  useLayoutEffect(() => {
    shownRef.current = visible
    heldRef.current?.setShown(visible)
  }, [visible])
  // The next load is the frame's own new attempt, not one a person asked for.
  const recovering = useRef(false)
  useEffect(() => {
    reachRef.current = { serverUrl, token, connected }
    controllerRef.current = controller
  }, [serverUrl, token, connected, controller])

  // What the previous load was, so a load that runs again can say why (`return-ledger.ts`).
  const loadedRef = useRef<FrameLoadIdentity | null>(null)
  // The listed build the last load started under, and when it started.
  const startedKey = useRef<string | null>(null)
  const startedAt = useRef(0)
  // Which build that is: only a browser loads again when it moves.
  const listedBuild = onPhone ? null : (keep?.build ?? ref?.build ?? null)
  useEffect(() => () => returnLedger.noteFrameGone(info.app.id), [info.app.id])

  useEffect(() => {
    const target = latestRef.current
    if (loadKey === null || target === null) {
      setState({ status: 'unavailable' })
      return undefined
    }
    let alive = true
    setState({ status: 'loading' })
    setBroken(false)
    startedWith.current = reachRef.current
    startedKey.current = `${target.cacheKey}#${String(target.hostApi)}`
    startedAt.current = performance.now()
    // Retry and Reload are a person's: a download already under way may be the one that hangs.
    const again = !recovering.current && loadedRef.current !== null && loadedRef.current.attempt !== attempt
    const identity: FrameLoadIdentity = { loadKey, version: listedBuild ?? '', attempt }
    returnLedger.noteFrameLoad(info.app.id, frameLoadReason(loadedRef.current, identity, recovering.current ? 'recovery' : 'person'))
    recovering.current = false
    loadedRef.current = identity
    const held = createFrameMediaDevice(Platform.OS, AppState)
    held.setShown(shownRef.current)
    heldRef.current = held
    const deps: PluginLoaderDeps = {
      fetchText: (uri, headers, signal, watch, build) => fetchPluginText(uri, build, headers, fetch, signal, watch),
      again,
      cache: pluginCache(),
      require: hostRequire(() => shownRef.current, held),
      confirm: (ref, source) =>
        verifyBuild(ref, source, {
          digest: sha256Hex,
          canAlwaysHash: onPhone,
          ask: ({ build }) => confirmBuild({ addonId: info.addonId, appId: info.app.id, platform: Platform.OS }, build, () => fetchAppInfos(controllerRef.current.getSystem()?.trpcClient)),
        }),
      ...(onPhone ? { held: phoneBuilds(), signature: phoneSignatureCheck() } : {}),
    }
    const loading = loadPlugin(target, deps).then(async (result) => {
      // The app reads where the person was once, when it mounts: a short read, usually over long before the bundle is.
      await placesRef.current?.ready()
      return result
    })
    void loading.then((result) => {
      if (!alive) {
        if (result.status === 'ok' && result.ticket !== undefined) void phoneBuilds().closed(target.family, result.ticket)
        return
      }
      if (result.status !== 'ok') log.warn('plugin', `${info.app.id} did not load`, { status: result.status, ...('message' in result ? { error: result.message } : {}) })
      // The list named a build the hub no longer has: the new list names one that loads.
      if (result.status === 'network' && result.moved === true) void queryClient.invalidateQueries({ queryKey: APPS_QUERY_SCOPE })
      if (result.status === 'ok') useAppInfoStore.getState().publishLoadedFrom(info.app.id, loadedFromOf(result.from))
      setState(result)
    })
    return () => {
      alive = false
      held.close()
    }
  }, [loadKey, listedBuild, attempt, info.addonId, info.app.id, onPhone, queryClient])

  // A load that failed on the NETWORK starts once more when how it is fetched changes (a renewed
  // token, another address) or the connection returns: an app opened while the hub was out of reach,
  // or refused with an expired token, must not stay on its error. One new load per change, and only
  // from that failure: an app that is loaded or loading never starts one for these.
  const failedOnNetwork = state.status === 'network'
  useEffect(() => {
    if (!failedOnNetwork || startedWith.current === null) return
    // The connection went down after the failure: its return is a change, whatever the load started under.
    if (!connected) startedWith.current = { ...startedWith.current, connected: false }
    if (!reachChanged(startedWith.current, { serverUrl, token, connected })) return
    recovering.current = true
    setAttempt((n) => n + 1)
  }, [failedOnNetwork, serverUrl, token, connected])

  // An app that did not load, or that crashed, has nothing to protect: when the hub lists another build, that one is tried.
  const notLoaded = broken || state.status === 'network' || state.status === 'eval-error' || state.status === 'host-mismatch'
  useEffect(() => {
    if (!onPhone || !notLoaded || listedKey === null || startedKey.current === null || startedKey.current === listedKey) return
    recovering.current = true
    setAttempt((n) => n + 1)
  }, [onPhone, notLoaded, listedKey])

  // Nobody signed in: nothing is recorded or restored. An update keeps the place.
  const runningBuild = state.status === 'ok' ? state.build : entry.version
  // Whether the person has touched the app since this load: what plays after that was asked for.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const acted = useMemo(() => ({ current: false }), [state])
  const navTrial = useMemo(() => (places === null ? null : createPlaceTrial(places.nav(info.addonId, info.app.id, runningBuild))), [places, info.addonId, info.app.id, runningBuild])
  const navMemory = useMemo(
    () => (navTrial === null ? null : { memory: navTrial.memory, restore: initialPath === '/', acted }),
    [navTrial, initialPath, acted],
  )
  const personActs = usePersonActs(acted)

  const sectionTrial = useMemo(() => (places === null ? null : createPlaceTrial(places.section(info.addonId, info.app.id))), [places, info.addonId, info.app.id])
  // One per run of the bundle, which starts its section keys over, and per launch: the same link opened twice asks twice.
  const sectionScope = useMemo(
    () => createSectionScope(sectionTrial?.memory ?? null, initialPath === '/'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sectionTrial, initialPath, state, launchSeq],
  )

  // One per run of the bundle and per link: hiding the app, or opening it plainly again, leaves it where it is.
  const [lastLink, setLastLink] = useState<number | null>(null)
  const linkLaunch = nextLinkLaunch(lastLink, initialPath, visible, launchSeq)
  if (linkLaunch !== lastLink) setLastLink(linkLaunch)
  const placeScope = useMemo(
    () => createKitPlaceScope(places === null ? null : { loaded: places.loaded, ready: places.ready, of: (name) => places.place(info.addonId, info.app.id, name) }, { appId: info.app.id, restore: initialPath === '/', acted }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places, info.addonId, info.app.id, acted, linkLaunch],
  )

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  // The strip or the bar already spends the top inset: the plugin sees none, the other edges unchanged.
  // Under an overlay bar or immersive nothing spent it, so the plugin sees the real one.
  const chrome = usePluginChrome()
  const spent = chromeSpendsTopInset(chrome)
  const insets = useSafeAreaInsets()
  const pluginInsets = useMemo(() => (spent ? { ...insets, top: 0 } : insets), [insets, spent])
  // A plugin that failed must not be what "Open at launch: Last used" reopens: file the Viewer as last used.
  const failed = state.status !== 'loading' && state.status !== 'ok'
  const leave = useCallback(() => useAppStore.getState().open({ appId: null }), [])
  // The plugin was filed away as failed: a later successful Retry files it back as last used.
  const demoted = useRef(false)
  // A render crash happens inside the commit of `ok`: its effect must not file the plugin back over it.
  const crashed = useRef(false)
  // A load reached `ok` and its bookkeeping has not run yet (the frame was hidden).
  const unfiled = useRef(true)
  const appId = info.app.id
  useEffect(() => {
    const store = useAppStore.getState()
    if (failed) {
      demoted.current = true
      store.setFailedApp(appId)
      store.remember(null)
    } else if (state.status === 'loading') {
      crashed.current = false
      unfiled.current = true
    } else if (state.status === 'ok' && !crashed.current && visible && unfiled.current) {
      // Once per load: showing a kept frame again is not a new success.
      unfiled.current = false
      // Only the app on screen: a hidden frame that recovered by itself after the person moved on
      // must not take "last used" or clear the failure of the app now shown. It files itself when
      // it is shown again.
      store.setFailedApp(null)
      if (demoted.current) {
        demoted.current = false
        store.remember(appId)
      }
    }
  }, [failed, state.status, appId, visible])
  const family = ref?.family ?? null
  useAppOnScreen(onPhone && visible && state.status === 'ok' && !broken ? family : null)
  const onCrash = useCallback((error: Error) => {
    log.error('plugin', `${appId} crashed while rendering`, { error: error.message })
    // Its tree is gone: nothing of the phone stays with it.
    heldRef.current?.close()
    setBroken(true)
    // Retry must not open again on a place that took the app down.
    navTrial?.failed()
    sectionTrial?.failed()
    placeScope.failed()
    // The next load opens another copy (`held-builds.ts`).
    if (onPhone && family !== null && state.status === 'ok') void phoneBuilds().crashed(family, state.build)
    demoted.current = true
    crashed.current = true
    useAppStore.getState().setFailedApp(appId)
    useAppStore.getState().remember(null)
  }, [appId, onPhone, family, state, navTrial, sectionTrial, placeScope])

  // The first render of a load is measured once (the callback is new only with a new load), and the copy that stays up is the one to fall back to.
  const onFirstRender = useCallback((): void => {
    if (!onPhone || state.status !== 'ok' || crashed.current) return
    useAppLoadMeasures.getState().record(appId, { ...state.cost, build: state.build, version: state.version, from: state.from, firstRenderMs: performance.now() - startedAt.current })
  }, [onPhone, state, appId])
  useEffect(() => {
    if (!onPhone || state.status !== 'ok' || family === null) return undefined
    const { build, ticket } = state
    if (!visible) {
      if (ticket !== undefined) void phoneBuilds().closed(family, ticket)
      return undefined
    }
    // Any end that runs this code is an orderly one: the app was alive, so an opening cut short says nothing about it.
    let open = true
    const close = (): void => {
      if (open && ticket !== undefined && !crashed.current) void phoneBuilds().closed(family, ticket)
      open = false
    }
    const timer = setTimeout(() => {
      if (crashed.current) return
      open = false
      void phoneBuilds().proved(family, build)
    }, APP_HEALTHY_AFTER_MS)
    const states = AppState.addEventListener('change', (next) => {
      if (next === 'background') close()
    })
    // The app may have left while the copy was evaluated, before anything listened.
    if (AppState.currentState === 'background') close()
    return () => {
      clearTimeout(timer)
      states.remove()
      close()
    }
  }, [onPhone, state, visible, family])

  const frame = useMemo(() => ({ appId: info.app.id, visible }), [info.app.id, visible])
  // The query this launch carries (`/apps/<id>?…`); a hidden frame keeps its params, a relaunch replaces them.
  const launch = useRef(NO_FRAME_LAUNCH)
  launch.current = nextFrameLaunch(launch.current, initialPath, visible, launchSeq)
  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]} testID="plugin-app-frame">
      {visible ? <FrameControls onReload={retry} /> : null}
      <KitFrameContext.Provider value={frame}>
      <KitLaunchContext.Provider value={launch.current.params}>
      <TopInsetSpentContext.Provider value={spent}>
      <WindowInsetsContext.Provider value={insets}>
      <SafeAreaInsetsContext.Provider value={pluginInsets}>
        <View style={styles.fill} {...personActs}>
          <PluginNavMemoryContext.Provider value={navMemory}>
          <SectionScopeContext.Provider value={sectionScope}>
          <KitPlaceContext.Provider value={placeScope}>
          <Body state={state} title={title} appId={info.app.id} initialPath={initialPath} onRetry={retry} onLeave={leave} onCrash={onCrash} onFirstRender={onFirstRender} t={t} />
          </KitPlaceContext.Provider>
          </SectionScopeContext.Provider>
          </PluginNavMemoryContext.Provider>
        </View>
      </SafeAreaInsetsContext.Provider>
      </WindowInsetsContext.Provider>
      </TopInsetSpentContext.Provider>
      </KitLaunchContext.Provider>
      </KitFrameContext.Provider>
    </View>
  )
}

/**
 * Same shell chrome as a framed app: the frame draws the strip above, reload = run the load again, and
 * the plugin's own Back asks the plugin first. Mounted only while the frame is the visible app, so a
 * kept (hidden) frame never takes the strip or the Back from the app on screen.
 */
function FrameControls({ onReload }: { readonly onReload: () => void }): null {
  usePublishWebStrip({ reloadable: true })
  useEffect(() => frameController.attachReload(onReload), [onReload])
  useEffect(() => frameController.attach(async () => runHostBack()), [])
  return null
}

interface BodyProps {
  readonly state: State
  readonly title: string
  readonly appId: string
  readonly initialPath: string
  readonly onRetry: () => void
  /** The way out of a failure: back to the Viewer. */
  readonly onLeave: () => void
  readonly onCrash: (error: Error) => void
  readonly onFirstRender: () => void
  readonly t: (key: string, options?: Record<string, unknown>) => string
}

function Body({ state, title, appId, initialPath, onRetry, onLeave, onCrash, onFirstRender, t }: BodyProps): React.JSX.Element {
  const { colors } = useTheme()
  const leaveAction = { label: t('v2.apps.pluginLeave'), onPress: onLeave, testID: 'plugin-leave' }
  switch (state.status) {
    case 'loading':
      return <ConnectingIndicator visible label={t('v2.apps.opening', { name: title })} dotColor={colors.primary} />
    case 'unavailable':
      return (
        <EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginNetworkBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} secondaryAction={leaveAction} />
      )
    case 'host-mismatch':
      return <EmptyState title={t('v2.apps.pluginUpdateTitle', { name: title })} body={t('v2.apps.pluginUpdateBody', { name: title })} secondaryAction={leaveAction} testID="plugin-host-mismatch" />
    case 'network':
      return (
        <EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginNetworkBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} secondaryAction={leaveAction} />
      )
    case 'eval-error':
      return (
        <EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginErrorBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} secondaryAction={leaveAction} />
      )
    case 'ok': {
      const Root = state.component
      return (
        <RenderErrorBoundary
          fallback={<EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginErrorBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} secondaryAction={leaveAction} />}
          onError={onCrash}
        >
          <NavigationIndependentTree>
            <Root appId={appId} initialPath={initialPath} />
            <FirstRender onShown={onFirstRender} />
          </NavigationIndependentTree>
        </RenderErrorBoundary>
      )
    }
  }
}

/** Mounts in the same commit as the app's root: its effect runs once the first render is committed. */
function FirstRender({ onShown }: { readonly onShown: () => void }): null {
  useEffect(() => {
    const frame = requestAnimationFrame(onShown)
    return () => cancelAnimationFrame(frame)
  }, [onShown])
  return null
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
