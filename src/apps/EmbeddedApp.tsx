/**
 * EmbeddedApp — an app the hub offered (`apps.listApps`), framed inside the viewer.
 *
 * Loaded from the base URL the endpoint race already won. On a phone the page is
 * signed in by a one-time browser handoff (`auth.createBrowserHandoff`): the URL
 * carries a code, never a token. On the hub-served web viewer it is a
 * same-origin iframe sharing the browser session. When a faster (local) route
 * appears the user is OFFERED the switch; the page is never reloaded under them.
 *
 * The shell and the page talk over the `app-bridge` envelope (`bridge-host.ts`):
 * the shell says `hello` when the page loads (and again when it says `ready`, so
 * an app that mounted late still hears it), replays the path a deep link
 * asked for, and forwards navigation. An unknown or malformed
 * message is ignored. The app draws its own navigation; the shell draws only its strip
 * (phone, native tablet) or nothing (a desktop web window, where the rail is the shell).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { desktopAppViewApi, platformCapabilities } from '../platform/capabilities.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { isLocalRouteChannel } from '../connection/route-channel.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import { useRouteChannel } from '../connection/use-route-channel.js'
import { isCapClient, capMutateOrThrowUntyped } from '../data/cap-query.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import {
  EMBEDDED_BY_VIEWER_SCRIPT,
  HANDOFF_LANDING,
  frameTargetOf,
  handoffUrl,
  parseHandoffPath,
  appUrl,
  desktopLoadAfter,
  planAdminFrame,
  shouldOfferLocalSwitch,
} from './admin-frame.js'
import type { AppInfo } from './app-catalog.js'

import { AppFrame } from './AppFrame.js'
import { DesktopAppView } from './DesktopAppView.js'
import { usePublishWebStrip } from './web-strip-store.js'
import { BRIDGE_FORWARDER_SCRIPT, pathOnly } from './app-frame-types.js'
import { useAppStore } from './app-store.js'
import { log } from '../lib/logger.js'
import { createPageLoadSwitch, createReadyNavigator, pageLoadSkipReason } from './ready-navigation.js'
import { bridgeChannel } from './bridge-channel.js'
import { frameController } from './frame-controller.js'
import { helloMessage, interpretAppMessage, navigateMessage, themeMessage } from './bridge-host.js'

const FRAME_SCRIPT = `${EMBEDDED_BY_VIEWER_SCRIPT} ${BRIDGE_FORWARDER_SCRIPT}`

export interface EmbeddedAppProps {
  readonly info: AppInfo
  /** The app's name as the viewer's language writes it. */
  readonly title: string
}

type Loaded =
  | { readonly status: 'minting' }
  | { readonly status: 'ready'; readonly uri: string; readonly base: string; readonly local: boolean }
  | { readonly status: 'failed' }

function pageOrigin(): string | null {
  return Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : null
}

export function EmbeddedApp({ info, title }: EmbeddedAppProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const { refetch: refetchApps } = useAppCatalog()
  const entry = useMemo(() => frameTargetOf(info.app.entry), [info.app.entry])
  const { controller } = useConnection()
  const liveBase = useLiveHubUrl()
  const channel = useRouteChannel()
  const nowLocal = isLocalRouteChannel(channel)
  const [reloadKey, setReloadKey] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>({ status: 'minting' })
  const [note, setNote] = useState<string | null>(null)
  const appId = info.app.id
  const generation = useRef(0)
  const readyNavigator = useRef(createReadyNavigator()).current
  const pageLoadSwitch = useRef(createPageLoadSwitch()).current

  const frameInput = useCallback(
    (base: string): Parameters<typeof planAdminFrame>[0] => ({
      os: Platform.OS,
      baseUrl: base,
      pageOrigin: pageOrigin(),
      appFrame: platformCapabilities().appFrame,
      ...(entry !== null ? { path: entry.path, auth: entry.auth } : {}),
    }),
    [entry],
  )
  const deepLinkPath = useAppStore((state) => state.entryPath)
  const desktopApi = useMemo(() => desktopAppViewApi(), [])
  const plan = liveBase === null || entry === null ? null : planAdminFrame(frameInput(liveBase))

  const load = useCallback(
    async (base: string, local: boolean): Promise<void> => {
      const mine = ++generation.current
      readyNavigator.reset()
      pageLoadSwitch.reset()
      setLoaded({ status: 'minting' })
      const framePlan = planAdminFrame(frameInput(base))
      log.info('apps', 'embedded app load', { appId, planKind: framePlan.kind })
      // A WebView and the desktop shell's view both carry no browser session: the handoff signs them in.
      if (framePlan.kind !== 'webview-handoff' && framePlan.kind !== 'desktop-view') {
        setLoaded({ status: 'ready', uri: framePlan.kind === 'iframe' ? framePlan.src : framePlan.href, base, local })
        return
      }
      try {
        const system = controller.getSystem()
        if (system === null) throw new Error('not connected')
        const client: unknown = system.trpcClient
        if (!isCapClient(client)) throw new Error('not connected')
        // untyped: `auth` is a core router, not a cap — no generated definition to type it against.
        const raw = await capMutateOrThrowUntyped(client, 'auth', 'createBrowserHandoff', { destination: HANDOFF_LANDING })
        const path = parseHandoffPath(raw)
        if (path === null) throw new Error('no handoff path')
        log.info('apps', 'embedded app handoff minted', { appId, minted: true })
        if (mine === generation.current) setLoaded({ status: 'ready', uri: handoffUrl(base, path), base, local })
      } catch (e) {
        log.info('apps', 'embedded app handoff failed', { appId, minted: false, error: e instanceof Error ? e.message : String(e) })
        if (mine === generation.current) setLoaded({ status: 'failed' })
      }
    },
    [controller, frameInput, readyNavigator, pageLoadSwitch, appId],
  )

  // First load, once the race has named a base. A later route change does NOT reload.
  const started = useRef(false)
  useEffect(() => {
    if (started.current || liveBase === null) return
    started.current = true
    void load(liveBase, nowLocal)
  }, [liveBase, nowLocal, load])

  const reload = (): void => {
    if (liveBase === null) return
    frameController.markLoaded()
    setNote(null)
    setReloadKey((k) => k + 1)
    // A handoff code is single-use: a reload mints a fresh one on the current route.
    void load(liveBase, nowLocal)
  }

  // The shell's account menu reloads the framed app through the controller.
  const reloadRef = useRef(reload)
  useEffect(() => {
    reloadRef.current = reload
  })
  useEffect(() => frameController.attachReload(() => reloadRef.current()), [])

  // The bridge: hello on load and on `ready`, the entry path a search result asked for, the app's nav events.
  const hello = useCallback((): void => {
    bridgeChannel.send(helloMessage())
    bridgeChannel.send(themeMessage(mode))
  }, [mode])
  const onAppMessage = useCallback(
    (data: unknown): void => {
      const event = interpretAppMessage(data)
      if (event === null) return
      log.info('apps', 'embedded app message', { appId, kind: event.kind, ...('path' in event ? { path: event.path } : {}) })
      const store = useAppStore.getState()
      switch (event.kind) {
        case 'ready': {
          const switchInput = { planKind: plan?.kind ?? null, target: entry, reportedPath: event.path }
          const pagePath = pageLoadSwitch.onReady(switchInput)
          log.info('apps', 'embedded app ready', {
            appId,
            planKind: switchInput.planKind,
            auth: entry?.auth ?? null,
            loadAfterHandoff: entry?.loadAfterHandoff ?? null,
            pageLoadSwitch: pagePath ?? `null: ${pageLoadSkipReason(switchInput)}`,
          })
          if (pagePath !== null) {
            log.info('apps', 'embedded app switches page', { appId, path: pathOnly(appUrl(loaded.status === 'ready' ? loaded.base : '', pagePath)) })
            // Signed in: a full page load (same base the handoff used) so the cookie jar carries the session.
            // The page speaks no bridge, so the frame is marked loaded here and nothing waits for a `ready`.
            setLoaded((prev) => (prev.status === 'ready' ? { ...prev, uri: appUrl(prev.base, pagePath) } : prev))
            frameController.markLoaded()
            store.clearEntryPath()
            break
          }
          hello()
          const wanted = readyNavigator.onReady({
            planKind: plan?.kind ?? null,
            target: entry,
            entryPath: store.entryPath,
            reportedPath: event.path,
          })
          if (wanted !== null) {
            bridgeChannel.send(navigateMessage(wanted))
            store.clearEntryPath()
          }
          frameController.markLoaded()
          store.setFramePath(event.path)
          break
        }
        case 'path':
          // The page announces its current path right after `ready`; only a different one is a move.
          if (store.framePath !== null && event.path !== store.framePath) frameController.markNavigated()
          store.setFramePath(event.path)
          break
        case 'invalidate':
          refetchApps()
          break
        case 'open-app':
          store.open({ appId: event.appId }, event.path)
          break
      }
    },
    [hello, refetchApps, plan, entry, readyNavigator, pageLoadSwitch, appId, loaded],
  )

  // The shell frame draws the strip above this app; what only this host knows goes to it.
  usePublishWebStrip({
    reloadable: plan?.kind !== 'new-tab',
  })

  const offer = loaded.status === 'ready' && liveBase !== null && shouldOfferLocalSwitch(loaded.local, nowLocal, loaded.base, liveBase)

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]} testID="embedded-app">
      {offer && liveBase !== null ? (
        <Pressable
          testID="embedded-switch-local"
          onPress={() => {
            setReloadKey((k) => k + 1)
            void load(liveBase, nowLocal)
          }}
          accessibilityRole="button"
          style={[styles.banner, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        >
          <Text style={[styles.bannerText, { color: colors.foreground }]}>{t('v2.apps.switchLocal')}</Text>
          <Text style={[styles.bannerAction, { color: colors.primary }]}>{t('v2.apps.switchLocalAction')}</Text>
        </Pressable>
      ) : null}
      {note !== null ? (
        <View style={[styles.banner, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Text style={[styles.bannerText, { color: colors.foregroundMuted }]}>{note}</Text>
        </View>
      ) : null}
      <View style={styles.fill}>
        {entry === null ? (
          <EmptyState title={t('v2.apps.unsupported', { name: title })} body={t('v2.apps.unsupportedBody')} />
        ) : plan === null || loaded.status === 'minting' ? (
          <ConnectingIndicator visible label={t('v2.apps.opening', { name: title })} dotColor={colors.primary} />
        ) : loaded.status === 'failed' ? (
          <EmptyState
            tone="danger"
            title={t('v2.apps.openFailed', { name: title })}
            action={{ label: t('v2.apps.reload'), onPress: reload }}
          />
        ) : plan.kind === 'new-tab' ? (
          <EmptyState
            title={t('v2.apps.newTab', { name: title })}
            body={t('v2.apps.newTabBody')}
            action={{ label: t('v2.apps.openInBrowser'), onPress: () => void Linking.openURL(loaded.uri) }}
          />
        ) : plan.kind === 'desktop-view' ? (
          desktopApi === null ? (
            <EmptyState tone="danger" title={t('v2.apps.openFailed', { name: title })} action={{ label: t('v2.apps.reload'), onPress: reload }} />
          ) : (
            <DesktopAppView
              key={reloadKey}
              api={desktopApi}
              request={{ hubOrigin: new URL(loaded.base).origin, handoffUrl: loaded.uri, loadAfter: desktopLoadAfter(entry, deepLinkPath) }}
              title={title}
              onRetry={reload}
              onLoaded={() => {
                frameController.markLoaded()
                // The deep link is spent: the view opened on it.
                useAppStore.getState().clearEntryPath()
              }}
            />
          )
        ) : (
          <AppFrame
            uri={loaded.uri}
            appId={appId}
            reloadKey={reloadKey}
            injectedBefore={FRAME_SCRIPT}
            onAppMessage={onAppMessage}
            onFrameLoad={hello}
            onUnhandled={(what) => setNote(t(what === 'download' ? 'v2.apps.downloadInBrowser' : 'v2.apps.openedInBrowser'))}
            testID="embedded-frame"
          />
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bannerText: { fontSize: TYPOGRAPHY.size.md, flexShrink: 1 },
  bannerAction: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
})
