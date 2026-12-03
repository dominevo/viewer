/**
 * PluginAppFrame — runs an `rn-plugin` app inside the shell: downloads (or reads from the cache) the
 * bundle, evaluates it against the host registry and mounts its root component in its own navigation
 * tree. A bundle that fails never takes the app down: every outcome has a screen here.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { NavigationIndependentTree } from '@react-navigation/native'
import { useTranslation } from 'react-i18next'

import { useServer } from '../app/ServerProvider.js'
import { addonAssetRequest } from '../apps/app-icons.js'
import type { AppInfo, RnPluginEntry } from '../apps/app-catalog.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { RenderErrorBoundary } from '../components/ui/RenderErrorBoundary.js'
import { useThumbAuth } from '../data/use-thumb-auth.js'
import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { hostRequire } from './host-modules.js'
import { pluginCache } from './plugin-cache.js'
import { loadPlugin, type PluginLoad, type PluginRef } from './plugin-loader.js'

export interface PluginAppFrameProps {
  readonly info: AppInfo & { readonly app: { readonly entry: RnPluginEntry } }
  readonly title: string
  /** The path inside the plugin to open on; the root of the app by default. */
  readonly initialPath?: string
}

async function fetchText(uri: string, headers?: Record<string, string>): Promise<string> {
  const response = await fetch(uri, headers === undefined ? undefined : { headers })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.text()
}

/** What to download for this platform, and under which cache key. */
export function pluginRefOf(addonId: string, entry: RnPluginEntry, platform: string, serverUrl: string, token: string | null): PluginRef {
  const asset = platform === 'web' ? entry.web : entry.native
  return {
    cacheKey: `${addonId}@${entry.version}:${asset}`,
    request: addonAssetRequest(platform, serverUrl, addonId, asset, token),
    hostApi: entry.hostApi,
  }
}

type State = { readonly status: 'loading' } | PluginLoad

export function PluginAppFrame({ info, title, initialPath = '/' }: PluginAppFrameProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { serverUrl } = useThumbAuth()
  const { token } = useServer()
  const entry = info.app.entry
  const [state, setState] = useState<State>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  const ref = useMemo(
    () => (serverUrl === null ? null : pluginRefOf(info.addonId, entry, Platform.OS, serverUrl, token)),
    [info.addonId, entry, serverUrl, token],
  )

  useEffect(() => {
    if (ref === null) return undefined
    let alive = true
    setState({ status: 'loading' })
    void loadPlugin(ref, { fetchText, cache: pluginCache(), require: hostRequire() }).then((result) => {
      if (!alive) return
      if (result.status !== 'ok') log.warn('plugin', `${info.app.id} did not load`, { status: result.status })
      setState(result)
    })
    return () => {
      alive = false
    }
  }, [ref, attempt, info.app.id])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]} testID="plugin-app-frame">
      <Body state={state} title={title} appId={info.app.id} initialPath={initialPath} onRetry={retry} t={t} />
    </View>
  )
}

interface BodyProps {
  readonly state: State
  readonly title: string
  readonly appId: string
  readonly initialPath: string
  readonly onRetry: () => void
  readonly t: (key: string, options?: Record<string, unknown>) => string
}

function Body({ state, title, appId, initialPath, onRetry, t }: BodyProps): React.JSX.Element {
  const { colors } = useTheme()
  switch (state.status) {
    case 'loading':
      return <ConnectingIndicator visible label={t('v2.apps.opening', { name: title })} dotColor={colors.primary} />
    case 'host-mismatch':
      return <EmptyState title={t('v2.apps.pluginUpdateTitle', { name: title })} body={t('v2.apps.pluginUpdateBody', { name: title })} testID="plugin-host-mismatch" />
    case 'network':
      return (
        <EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginNetworkBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} />
      )
    case 'eval-error':
      return (
        <EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginErrorBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} />
      )
    case 'ok': {
      const Root = state.component
      return (
        <RenderErrorBoundary
          fallback={<EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} body={t('v2.apps.pluginErrorBody', { name: title })} action={{ label: t('v2.apps.pluginRetry'), onPress: onRetry }} />}
          onError={(error) => log.error('plugin', `${appId} crashed while rendering`, { error: error.message })}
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
