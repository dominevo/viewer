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
 * asked for or the one the person left (`frame-place.ts`), and forwards navigation. An unknown or malformed
 * message is ignored. A page the system ended is opened again through the same load, once it is on screen and the
 * hub is connected, and only so often (`page-end.ts`); a handoff that fails then is tried once more after the
 * connection answered. The app draws its own navigation; the shell draws only its strip
 * (phone, native tablet) or nothing (a desktop web window, where the rail is the shell).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { desktopAppViewApi, platformCapabilities } from '../platform/capabilities.js'
import { ConnectingIndicator } from '../components/ui/ConnectingIndicator.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { RESUME_PROBE_DEADLINE_MS } from '../connection/resume-probe.js'
import { isLocalRouteChannel } from '../connection/route-channel.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import { useRouteChannel } from '../connection/use-route-channel.js'
import { isCapClient, capMutateOrThrowUntyped } from '../data/cap-query.js'
import { withQueryDeadline } from '../data/query-deadline.js'
import { useAppCatalog } from '../data/use-apps.js'
import { isAppForeground } from '../hooks/app-foreground.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import {
  EMBEDDED_BY_VIEWER_SCRIPT,
  handoffRequestFor,
  frameTargetOf,
  handoffUrl,
  parseHandoffPath,
  desktopLoadAfter,
  planAdminFrame,
  shouldOfferLocalSwitch,
} from './admin-frame.js'
import type { AppInfo } from './app-catalog.js'

import { AppFrame } from './AppFrame.js'
import { DesktopAppView } from './DesktopAppView.js'
import { usePublishWebStrip } from './web-strip-store.js'
import { BRIDGE_FORWARDER_SCRIPT } from './app-frame-types.js'
import { useAppStore } from './app-store.js'
import { log } from '../lib/logger.js'
import { createReadyNavigator, landingNavigatesItself } from './ready-navigation.js'
import { createFramePlace } from './frame-place.js'
import { pathnameOf } from './place-model.js'
import { createPageEndBound } from './page-end.js'
import { useFrameShown } from './use-frame-shown.js'
import { usePlaceSession } from './use-place-session.js'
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
  | {
      readonly status: 'ready'
      readonly uri: string
      readonly base: string
      readonly local: boolean
      /** The page the person left, which this load opens on. */
      readonly remembered: string | null
      /** Which load this is: only its own page can end it. */
      readonly generation: number
    }
  /** The system ended the page; it is opened again when it can be seen. */
  | { readonly status: 'ended'; readonly path: string | null }
  /** Opening it again by itself failed: once more, after the connection answered. */
  | { readonly status: 'unconfirmed' }
  | { readonly status: 'failed' }

/** Who asked for a load: a person, the app after an ended page, or its one second try. */
type LoadAttempt = 'asked' | 'reopen' | 'second-try'

function pageOrigin(): string | null {
  return Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : null
}

export function EmbeddedApp({ info, title }: EmbeddedAppProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors, mode } = useTheme()
  const { refetch: refetchApps } = useAppCatalog()
  const entry = useMemo(() => frameTargetOf(info.app.entry), [info.app.entry])
  const { controller, state: connection } = useConnection()
  const foreground = useAppForeground()
  const shown = useFrameShown()
  const liveBase = useLiveHubUrl()
  const channel = useRouteChannel()
  const nowLocal = isLocalRouteChannel(channel)
  const [reloadKey, setReloadKey] = useState(0)
  const [loaded, setLoaded] = useState<Loaded>({ status: 'minting' })
  const [note, setNote] = useState<string | null>(null)
  const appId = info.app.id
  const generation = useRef(0)
  const [readyNavigator] = useState(createReadyNavigator)
  const places = usePlaceSession()
  const mount = entry?.path ?? '/'
  const place = useMemo(() => createFramePlace(places?.frame(appId) ?? null, mount), [places, appId, mount])
  useEffect(() => () => place.leave(), [place])
  /** The page of this load answered: a link that comes now has to be sent to it. */
  const answered = useRef(false)
  const [pageEndBound] = useState(() => createPageEndBound())
  /** The last load whose page was said to have ended: the system may say it twice. */
  const endedGeneration = useRef(0)
  /** When the page on screen was given its address, or finished loading. */
  const loadedAt = useRef(0)
  /** The path the page last reported, without its query: for the log. */
  const lastPath = useRef<string | null>(null)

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
    async (base: string, local: boolean, attempt: LoadAttempt = 'asked'): Promise<void> => {
      const mine = ++generation.current
      readyNavigator.reset()
      answered.current = false
      setLoaded({ status: 'minting' })
      await places?.ready()
      if (mine !== generation.current) return
      const remembered = place.begin(useAppStore.getState().entryPath)
      const input = frameInput(base)
      const framePlan = planAdminFrame(remembered === null ? input : { ...input, path: remembered })
      const show = (uri: string): void => {
        place.started()
        loadedAt.current = Date.now()
        setLoaded({ status: 'ready', uri, base, local, remembered, generation: mine })
      }
      log.info('apps', 'embedded app load', { appId, planKind: framePlan.kind })
      // A WebView and the desktop shell's view both carry no browser session: the handoff signs them in.
      if (framePlan.kind !== 'webview-handoff' && framePlan.kind !== 'desktop-view') {
        show(framePlan.kind === 'iframe' ? framePlan.src : framePlan.href)
        return
      }
      try {
        const system = controller.getSystem()
        if (system === null) throw new Error('not connected')
        const client: unknown = system.trpcClient
        if (!isCapClient(client)) throw new Error('not connected')
        // untyped: `auth` is a core router, not a cap — no generated definition to type it against.
        const raw = await capMutateOrThrowUntyped(client, 'auth', 'createBrowserHandoff', handoffRequestFor(framePlan.kind, entry, remembered))
        const path = parseHandoffPath(raw)
        if (path === null) throw new Error('no handoff path')
        log.info('apps', 'embedded app handoff minted', { appId, minted: true })
        if (mine === generation.current) show(handoffUrl(base, path))
      } catch (e) {
        log.info('apps', 'embedded app handoff failed', { appId, minted: false, error: e instanceof Error ? e.message : String(e) })
        // A socket that just came back may still be dead: an automatic load is not given up on its first answer.
        if (mine === generation.current) setLoaded({ status: attempt === 'reopen' ? 'unconfirmed' : 'failed' })
      }
    },
    [controller, frameInput, readyNavigator, appId, entry, places, place],
  )

  // First load, once the race has named a base. A later route change does NOT reload.
  const started = useRef(false)
  useEffect(() => {
    if (started.current || liveBase === null) return
    started.current = true
    void load(liveBase, nowLocal)
  }, [liveBase, nowLocal, load])

  /** A fresh load of the app, on the page the person was on. */
  const reopen = (attempt: LoadAttempt): void => {
    if (liveBase === null) return
    frameController.markLoaded()
    setNote(null)
    setReloadKey((k) => k + 1)
    // A handoff code is single-use: a reload mints a fresh one on the current route.
    void load(liveBase, nowLocal, attempt)
  }
  /** The reload a person asked for. */
  const reload = (): void => {
    pageEndBound.reset()
    reopen('asked')
  }

  // The view of an ended page is taken down at once: on Android it cannot be used again.
  const onPageEnded = (ended: number): void => {
    if (ended !== generation.current || ended === endedGeneration.current) return
    endedGeneration.current = ended
    answered.current = false
    readyNavigator.reset()
    const path = lastPath.current
    log.warn('apps', 'app page ended', { appId, platform: Platform.OS, inFront: isAppForeground(AppState.currentState), sinceLoadMs: Date.now() - loadedAt.current, path })
    if (pageEndBound.mayReopen()) {
      setLoaded({ status: 'ended', path })
      return
    }
    log.warn('apps', 'app page keeps ending, given up', { appId, platform: Platform.OS, path })
    setLoaded({ status: 'failed' })
  }

  const reopenRef = useRef(reopen)
  useEffect(() => {
    reopenRef.current = reopen
  })
  // Not while nobody looks, under another page, or before the hub answers: the handoff needs it.
  useEffect(() => {
    if (loaded.status !== 'ended' || !foreground || !shown || connection !== 'connected' || liveBase === null) return
    log.info('apps', 'app page opened again', { appId, platform: Platform.OS, path: loaded.path })
    reopenRef.current('reopen')
  }, [loaded, foreground, shown, connection, liveBase, appId])
  // `connected` alone does not say the socket answers. A change of it asks again; no answer ends here.
  useEffect(() => {
    if (loaded.status !== 'unconfirmed' || !foreground || !shown || connection !== 'connected') return undefined
    const system = controller.getSystem()
    if (system === null) return undefined
    let current = true
    withQueryDeadline(system.trpcClient.auth.me.query(), 'auth.me (app reopen)', RESUME_PROBE_DEADLINE_MS).then(
      () => {
        if (current) reopenRef.current('second-try')
      },
      (e: unknown) => {
        if (!current) return
        log.info('apps', 'app page not opened again', { appId, error: e instanceof Error ? e.message : String(e) })
        setLoaded({ status: 'failed' })
      },
    )
    return () => {
      current = false
    }
  }, [loaded, foreground, shown, connection, controller, appId])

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
      // Without the query: it may hold what the person typed, or a code.
      log.info('apps', 'embedded app message', { appId, kind: event.kind, ...('path' in event && event.path !== undefined ? { path: pathnameOf(event.path) } : {}) })
      if ('path' in event && event.path !== undefined && event.kind !== 'open-app') lastPath.current = pathnameOf(event.path)
      const store = useAppStore.getState()
      switch (event.kind) {
        case 'ready': {
          if (landingNavigatesItself(plan?.kind ?? null, entry)) {
            // The handoff named the page as `next`: the landing opens it. The page speaks no bridge, so nothing waits for a `ready`.
            log.info('apps', 'embedded app ready', { appId, planKind: plan?.kind ?? null, auth: entry?.auth ?? null, navigates: false })
            frameController.markLoaded()
            store.clearEntryPath()
            place.report(event.path)
            break
          }
          hello()
          const wanted = readyNavigator.onReady({
            planKind: plan?.kind ?? null,
            target: entry,
            entryPath: store.entryPath,
            remembered: place.pending(),
            reportedPath: event.path,
          })
          place.report(event.path)
          if (store.entryPath !== null) place.sentTo(store.entryPath)
          answered.current = true
          if (wanted !== null) {
            bridgeChannel.send(navigateMessage(wanted))
            store.clearEntryPath()
          }
          frameController.markLoaded()
          store.setFramePath(event.path)
          break
        }
        case 'path':
          readyNavigator.moved(event.path)
          // The page announces its current path right after `ready`; only a different one is a move.
          if (store.framePath !== null && event.path !== store.framePath) frameController.markNavigated()
          place.report(event.path)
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
    [hello, refetchApps, plan, entry, readyNavigator, appId, place],
  )

  // A link to this app while its page is already up: no `ready` is coming to carry it.
  const launchSeq = useAppStore((state) => state.launchSeq)
  const planKind = plan?.kind ?? null
  useEffect(() => {
    const store = useAppStore.getState()
    if (store.entryPath === null || !answered.current) return
    if (planKind === 'desktop-view') {
      // The desktop's view cannot be navigated: it is opened again, on the link.
      reloadRef.current()
      return
    }
    place.sentTo(store.entryPath)
    readyNavigator.linkSent(store.entryPath)
    bridgeChannel.send(navigateMessage(store.entryPath))
    store.clearEntryPath()
  }, [launchSeq, planKind, place, readyNavigator])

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
        ) : plan === null || loaded.status === 'minting' || loaded.status === 'ended' || loaded.status === 'unconfirmed' ? (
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
              request={{ hubOrigin: new URL(loaded.base).origin, handoffUrl: loaded.uri, loadAfter: desktopLoadAfter(entry, deepLinkPath, loaded.remembered) }}
              title={title}
              onRetry={reload}
              onLoaded={() => {
                frameController.markLoaded()
                answered.current = true
                place.landed()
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
            onFrameLoad={() => {
              loadedAt.current = Date.now()
              hello()
            }}
            onFrameFailed={place.failed}
            onPageEnded={() => onPageEnded(loaded.generation)}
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
