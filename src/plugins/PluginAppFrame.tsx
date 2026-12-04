/**
 * PluginAppFrame — runs an `rn-plugin` app inside the shell. It puts the same shell strip over the
 * plugin that a framed app gets, and the plugin fills everything below it. The frame downloads (or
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
import { ShellStrip } from '../apps/ShellStrip.js'
import { frameController } from '../apps/frame-controller.js'
import { shellStripHeight } from '../apps/shell-model.js'
import { useShellRailShown } from '../apps/use-shell.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { runHostBack } from './host-back.js'
import { hostRequire } from './host-modules.js'
import { pluginCache } from './plugin-cache.js'
import { fetchPluginText, loadPlugin, pluginRefOf, type PluginLoad } from './plugin-loader.js'

export interface PluginAppFrameProps {
  readonly info: AppInfo & { readonly app: { readonly entry: RnPluginEntry } }
  readonly title: string
  /** The path inside the plugin to open on; the root of the app by default. */
  readonly initialPath?: string
}

/** `unavailable`: there is nothing to load yet (no server address / hub id), so the frame must not wait forever. */
type State = { readonly status: 'loading' } | { readonly status: 'unavailable' } | PluginLoad

export function PluginAppFrame({ info, title, initialPath = '/' }: PluginAppFrameProps): React.JSX.Element {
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

  useEffect(() => {
    if (ref === null) {
      setState({ status: 'unavailable' })
      return undefined
    }
    let alive = true
    setState({ status: 'loading' })
    void loadPlugin(ref, { fetchText: (uri, headers) => fetchPluginText(uri, entry.version, headers, fetch), cache: pluginCache(), require: hostRequire() }).then((result) => {
      if (!alive) return
      if (result.status !== 'ok') log.warn('plugin', `${info.app.id} did not load`, { status: result.status, ...('message' in result ? { error: result.message } : {}) })
      setState(result)
    })
    return () => {
      alive = false
    }
  }, [ref, entry.version, attempt, info.app.id])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  // Same shell chrome as a framed app: the strip where no rail is the shell, reload = run the load again.
  const railShown = useShellRailShown()
  const stripHeight = shellStripHeight({ isWeb: Platform.OS === 'web', railShown })
  useEffect(() => frameController.attachReload(retry), [retry])
  // The strip's Back asks the plugin first; attached for exactly as long as the plugin is mounted, so no stale controller runs.
  useEffect(() => frameController.attach(async () => runHostBack()), [])
  // The strip already spends the top inset: the plugin sees none, the other edges unchanged.
  const insets = useSafeAreaInsets()
  const pluginInsets = useMemo(() => (stripHeight > 0 ? { ...insets, top: 0 } : insets), [insets, stripHeight])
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

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]} testID="plugin-app-frame">
      {stripHeight > 0 ? <ShellStrip title={title} local={null} railShown={railShown} onReload={retry} /> : null}
      <SafeAreaInsetsContext.Provider value={pluginInsets}>
        <View style={styles.fill}>
          <Body state={state} title={title} appId={info.app.id} initialPath={initialPath} onRetry={retry} onLeave={leave} onCrash={onCrash} t={t} />
        </View>
      </SafeAreaInsetsContext.Provider>
    </View>
  )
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
