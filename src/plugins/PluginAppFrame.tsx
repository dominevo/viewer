/**
 * PluginAppFrame — runs an `rn-plugin` app inside the shell. A plugin that declares nothing wears the
 * same strip a framed app gets (drawn by the shell frame) and fills everything below it; one that
 * declares a header through the kit (`kit-shell.ts`) gets the normal shell top bar instead, drawn
 * HERE at the top of the frame (`plugin-chrome.ts` decides), and one that asks for the whole window
 * gets no bar. The frame downloads (or
 * reads from the cache) the bundle, evaluates it against the host registry and mounts its root
 * component in its own navigation tree. A bundle that fails never takes the app down: every outcome
 * has a screen here.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { NavigationIndependentTree } from '@react-navigation/native'
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { useAppStore } from '../apps/app-store.js'
import { useServer } from '../app/ServerProvider.js'
import type { AppInfo, RnPluginEntry } from '../apps/app-catalog.js'
import { frameController } from '../apps/frame-controller.js'
import { usePublishWebStrip } from '../apps/web-strip-store.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { frameLoadReason, returnLedger, type FrameLoadIdentity } from '../connection/return-ledger.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { log } from '../lib/logger.js'
import { TopInsetSpentContext } from '../navigation/shell-top-inset.js'
import { useTheme } from '../theme/theme-provider.js'
import { chromeSpendsTopInset, usePluginChrome } from './plugin-chrome.js'
import { loadedFromOf, useAppInfoStore } from '../apps/app-info-store.js'
import { runHostBack } from './host-back.js'
import { KitFrameContext } from './kit-frame.js'
import { KitLaunchContext } from './kit-launch.js'
import { NO_FRAME_LAUNCH, nextFrameLaunch } from '../apps/app-launch-link.js'
import { hostRequire } from './host-modules.js'
import { pluginCache } from './plugin-cache.js'
import { PluginNavMemoryContext } from './remembering-navigation.js'
import { pluginNavKey } from './plugin-nav-memory.js'
import { fetchPluginText, loadPlugin, pluginRefOf, type PluginLoad } from './plugin-loader.js'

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

export function PluginAppFrame({ info, title, initialPath = '/', launchSeq = 0, visible = true }: PluginAppFrameProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { serverUrl } = useThumbAuth()
  const { token, server } = useServer()
  const hubId = server?.id ?? null
  const entry = info.app.entry
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  const ref = useMemo(
    () => (serverUrl === null || hubId === null ? null : pluginRefOf({ hubId, addonId: info.addonId, entry, platform: Platform.OS, serverUrl, token })),
    [info.addonId, entry, serverUrl, hubId, token],
  )

  // WHAT is loaded (hub, addon, asset, version, host API) is the load's identity. HOW it is fetched
  // (the route in use, the access token) is read when a load starts and never starts one: a renewed
  // token or another route to the same hub ran the bundle again and remounted the app (planning#1531).
  const loadKey = ref === null ? null : `${ref.cacheKey}#${String(ref.hostApi)}`
  const latestRef = useRef(ref)
  useEffect(() => {
    latestRef.current = ref
  }, [ref])

  // What the previous load was, so a load that runs again can say why (`return-ledger.ts`).
  const loadedRef = useRef<FrameLoadIdentity | null>(null)
  useEffect(() => () => returnLedger.noteFrameGone(info.app.id), [info.app.id])

  useEffect(() => {
    const target = latestRef.current
    if (loadKey === null || target === null) {
      setState({ status: 'unavailable' })
      return undefined
    }
    let alive = true
    setState({ status: 'loading' })
    const identity: FrameLoadIdentity = { loadKey, version: entry.version, attempt }
    returnLedger.noteFrameLoad(info.app.id, frameLoadReason(loadedRef.current, identity))
    loadedRef.current = identity
    void loadPlugin(target, { fetchText: (uri, headers) => fetchPluginText(uri, entry.version, headers, fetch), cache: pluginCache(), require: hostRequire() }).then((result) => {
      if (!alive) return
      if (result.status !== 'ok') log.warn('plugin', `${info.app.id} did not load`, { status: result.status, ...('message' in result ? { error: result.message } : {}) })
      if (result.status === 'ok') useAppInfoStore.getState().publishLoadedFrom(info.app.id, loadedFromOf(result.from))
      setState(result)
    })
    return () => {
      alive = false
    }
  }, [loadKey, entry.version, attempt, info.app.id])

  // Without a hub there is nothing to key the memory on: nothing is recorded or restored.
  const navMemory = useMemo(
    () => (hubId === null ? null : { key: pluginNavKey(hubId, info.addonId, info.app.id, entry.version), restore: initialPath === '/' }),
    [hubId, info.addonId, info.app.id, entry.version, initialPath],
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
  const appId = info.app.id
  useEffect(() => {
    const store = useAppStore.getState()
    if (failed) {
      demoted.current = true
      store.setFailedApp(appId)
      store.remember(null)
    } else if (state.status === 'loading') {
      crashed.current = false
    } else if (state.status === 'ok' && !crashed.current) {
      store.setFailedApp(null)
      if (demoted.current) {
        demoted.current = false
        store.remember(appId)
      }
    }
  }, [failed, state.status, appId])
  const onCrash = useCallback((error: Error) => {
    log.error('plugin', `${appId} crashed while rendering`, { error: error.message })
    demoted.current = true
    crashed.current = true
    useAppStore.getState().setFailedApp(appId)
    useAppStore.getState().remember(null)
  }, [appId])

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
      <SafeAreaInsetsContext.Provider value={pluginInsets}>
        <View style={styles.fill}>
          <PluginNavMemoryContext.Provider value={navMemory}>
          <Body state={state} title={title} appId={info.app.id} initialPath={initialPath} onRetry={retry} onLeave={leave} onCrash={onCrash} t={t} />
          </PluginNavMemoryContext.Provider>
        </View>
      </SafeAreaInsetsContext.Provider>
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
  readonly t: (key: string, options?: Record<string, unknown>) => string
}

function Body({ state, title, appId, initialPath, onRetry, onLeave, onCrash, t }: BodyProps): React.JSX.Element {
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
          </NavigationIndependentTree>
        </RenderErrorBoundary>
      )
    }
  }
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
