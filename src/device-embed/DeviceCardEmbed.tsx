/**
 * DeviceCardEmbed (native) — the hub's device card (`/embed/device/<id>`) in a
 * WebView that fills the space it is given. See `device-embed-url.ts` for the
 * auth path; the web build has its own `<iframe>` twin (`.web.tsx`).
 *
 * One document. A later device or a renewed access token is a message
 * (`use-device-card-document.ts`), not a new page. The spinner stays until
 * that device's card posts `card-ready`. Leaving the detail screen parks the
 * document in `DeviceCardSheetHost`; this component does not keep it.
 *
 * The WebView takes the remaining height and scrolls inside: the card opens
 * its own dialogs (power confirm, timed run, consumable reset) as fixed
 * overlays centred in the page's viewport, which is only the visible area when
 * the WebView is the visible area.
 *
 * A page the system ended is mounted anew, as a Retry does, so often and no more (`apps/page-end.ts`, planning#1775).
 * One ended while the app is in the background or not connected waits for the return and the connection.
 *
 * The page renders behind the admin's sign-in guard; a load that lands
 * anywhere but the card (the guard's `/login`, a link off the hub) is shown as
 * the card being unavailable, never followed.
 */
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native'
import { WebView } from 'react-native-webview'
import { useTranslation } from 'react-i18next'
import { useServer } from '../app/ServerProvider.js'
import { useLiveHubUrl } from '../connection/use-live-hub-url.js'
import { createPageEndBound } from '../apps/page-end.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useAppForeground } from '../hooks/use-screen-active.js'
import { log } from '../lib/logger.js'
import { EmptyState } from '../components/ui/EmptyState.js'
import { SlidersHorizontal } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import {
  buildDeviceEmbedUrl,
  buildSessionSeedScript,
  deviceEmbedLang,
  isDeviceEmbedPath,
  isSameHubOrigin,
} from './device-embed-url.js'
import { markDeviceEmbed } from './device-embed-timing.js'
import {
  peekDeviceCardConfirm,
  subscribeDeviceCardSession,
  takeDeviceCardConfirm,
} from './device-card-session.js'
import {
  beginControlDrag,
  CONTROL_DRAG_BRIDGE_SCRIPT,
  endControlDrag,
  parseControlDragMessage,
} from '../components/ui/control-drag-lock.js'
import {
  deviceCardCommandScript,
  useDeviceCardDocument,
  type DeviceCardHostCommand,
} from './use-device-card-document.js'

export interface DeviceCardEmbedProps {
  readonly deviceId: number
  /** Bottom safe-area padding the card keeps clear of (home indicator). */
  readonly bottomInset: number
  /** False while the sheet is parked. A parked card does not count as shown. */
  readonly active?: boolean
}

interface NavigationLike {
  readonly url: string
}

export function DeviceCardEmbed({
  deviceId,
  bottomInset,
  active = true,
}: DeviceCardEmbedProps): React.JSX.Element {
  const { t, i18n } = useTranslation()
  const { colors, mode } = useTheme()
  const { token } = useServer()
  const serverUrl = useLiveHubUrl()
  const { state: connection } = useConnection()
  const foreground = useAppForeground()
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null)
  const uri =
    serverUrl === null
      ? null
      : buildDeviceEmbedUrl({ serverUrl, deviceId, theme: mode, lang: deviceEmbedLang(i18n.language) })
  const deliver = useCallback((command: DeviceCardHostCommand): void => {
    webRef.current?.injectJavaScript(deviceCardCommandScript(command))
  }, [])
  const doc = useDeviceCardDocument({
    deviceId,
    uri,
    token,
    theme: mode,
    lang: deviceEmbedLang(i18n.language),
    deliver,
  })

  // The prompt a link armed opens once the card of THAT device is up and visible; taking it clears it, so a re-render or a
  // return to the page finds none, and a later link arms (and opens) it again. Opening it runs nothing: the user confirms
  // inside the page.
  const armed = useSyncExternalStore(subscribeDeviceCardSession, () => peekDeviceCardConfirm(deviceId))
  useEffect(() => {
    if (!active || doc.state !== 'ready' || armed === null) return
    const word = takeDeviceCardConfirm(deviceId)
    if (word !== null) deliver({ type: 'open-confirm', deviceId, word })
  }, [active, armed, deliver, deviceId, doc.state])

  const onNavigation = useCallback(
    (nav: NavigationLike) => {
      if (!isDeviceEmbedPath(nav.url)) doc.fail()
    },
    [doc.fail],
  )

  const allowLoad = useCallback(
    (nav: NavigationLike): boolean => serverUrl !== null && isSameHubOrigin(nav.url, serverUrl),
    [serverUrl],
  )

  // The page reports a control's drag; this card holds at most ONE claim on the
  // lock and gives it up with the page or the card, so a sheet is never left frozen.
  const claimedRef = useRef(false)
  const releaseDrag = useCallback((): void => {
    if (!claimedRef.current) return
    claimedRef.current = false
    endControlDrag()
  }, [])
  const onMessage = useCallback(
    (raw: string): void => {
      const drag = parseControlDragMessage(raw)
      if (drag === null) {
        doc.onPageMessage(raw)
        return
      }
      if (drag.active === claimedRef.current) return
      claimedRef.current = drag.active
      if (drag.active) beginControlDrag()
      else endControlDrag()
    },
    [doc.onPageMessage],
  )
  // The WebView is gone (card unavailable) or replaced (a retry), or the card is.
  const isDrawn = uri !== null && doc.state !== 'failed' && doc.documentUri !== null
  useEffect(() => releaseDrag, [isDrawn, doc.webViewKey, releaseDrag])
  // A new page never ends a drag the one before it began.
  const onLoadStart = useCallback((): void => {
    releaseDrag()
    doc.onLoadStart()
  }, [doc.onLoadStart, releaseDrag])

  const [pageEndBound] = useState(() => createPageEndBound())
  /** The web view whose page was said to have ended: the system may say it twice. */
  const endedKey = useRef<string | null>(null)
  /** The web view on screen: an end told by any other changes nothing. */
  const drawnKey = useRef<string | null>(null)
  /** The same key as `endedKey`, while its view waits to be mounted anew. */
  const [waitingKey, setWaitingKey] = useState<string | null>(null)
  const waiting = waitingKey === doc.webViewKey
  useEffect(() => {
    drawnKey.current = isDrawn && !waiting ? doc.webViewKey : null
  }, [isDrawn, waiting, doc.webViewKey])
  const { retry } = doc
  useEffect(() => {
    if (!waiting || !foreground || connection !== 'connected') return
    log.info('apps', 'device card page opened again', { deviceId, platform: Platform.OS })
    retry()
  }, [waiting, foreground, connection, deviceId, retry])
  const onPageEnded = (key: string): void => {
    if (key !== drawnKey.current || key === endedKey.current) return
    endedKey.current = key
    releaseDrag()
    log.warn('apps', 'device card page ended', { deviceId, platform: Platform.OS })
    if (!pageEndBound.mayReopen()) {
      log.warn('apps', 'device card page keeps ending, given up', { deviceId, platform: Platform.OS })
      doc.fail()
      return
    }
    // The dead view is taken down now, and the effect above mounts the next.
    setWaitingKey(key)
  }

  useEffect(() => {
    if (active && doc.state === 'ready') markDeviceEmbed('visible', deviceId)
  }, [active, deviceId, doc.state])

  if (uri === null || doc.state === 'failed' || doc.documentUri === null) {
    return (
      <EmptyState
        icon={SlidersHorizontal}
        tone="danger"
        title={t('v2.deviceDetail.unavailable')}
        action={
          uri === null
            ? undefined
            : {
                label: t('v2.live.retry'),
                onPress: () => {
                  pageEndBound.reset()
                  doc.retry()
                },
                testID: 'device-card-retry',
              }
        }
        testID="device-card-error"
      />
    )
  }

  return (
    // Transparent: the page is too (`?host=viewer`), so the sheet is the background.
    <View style={[styles.fill, styles.clear, { paddingBottom: bottomInset }]}>
      {waiting ? null : (
        <WebView
          key={doc.webViewKey}
          ref={webRef}
          testID="device-card-webview"
          source={{ uri: doc.documentUri }}
          injectedJavaScriptBeforeContentLoaded={buildSessionSeedScript(token)}
          injectedJavaScript={CONTROL_DRAG_BRIDGE_SCRIPT}
          onShouldStartLoadWithRequest={allowLoad}
          onNavigationStateChange={onNavigation}
          onLoadStart={onLoadStart}
          onLoadEnd={doc.onLoadEnd}
          onMessage={(event) => onMessage(event.nativeEvent.data)}
          onError={doc.fail}
          onHttpError={doc.fail}
          onContentProcessDidTerminate={() => onPageEnded(doc.webViewKey)}
          onRenderProcessGone={() => onPageEnded(doc.webViewKey)}
          style={[styles.fill, styles.clear]}
          originWhitelist={['http://*', 'https://*']}
          javaScriptEnabled
          domStorageEnabled
          setSupportMultipleWindows={false}
        />
      )}
      {doc.state === 'loading' || waiting ? (
        <View style={styles.overlay} pointerEvents="none" testID="device-card-loading">
          <ActivityIndicator color={colors.foregroundMuted} />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clear: { backgroundColor: 'transparent' },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
