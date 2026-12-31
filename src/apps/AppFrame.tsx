/**
 * AppFrame (native) — one page in a react-native-webview: the Admin UI inside
 * the viewer.
 *
 *  - the Android back button walks the page's own history first, and only then
 *    leaves the frame (the screen's back handling);
 *  - only the frame's own origin loads here; any other http(s) link, and an iOS
 *    file download, are handed to the system (`Linking`), and `javascript:` /
 *    `data:` are dropped; the injected script also checks the origin itself — the page cannot be told to save a file here;
 *  - the page talks to the shell over the `app-bridge` envelope (`bridge-host.ts`); this frame only carries the messages;
 *  - a page-load failure is shown by the caller's reload control, not swallowed;
 *  - a page whose process the system ended (iOS in the background, mostly) is reported to the caller, who opens it
 *    again (planning#1775).
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import { BackHandler, Linking, Platform, StyleSheet, View } from 'react-native'
import { WebView, type WebViewNavigation } from 'react-native-webview'

import { log } from '../lib/logger.js'
import { useTheme } from '../theme/theme-provider.js'
import { deliverToPageScript, frameOriginOf, navigationDecision, originGuardedScript, pathOnly, type AppFrameProps } from './app-frame-types.js'
import { bridgeChannel } from './bridge-channel.js'
import { frameController } from './frame-controller.js'
import { useFrameShown } from './use-frame-shown.js'

export function AppFrame({ uri, appId, injectedBefore, reloadKey, testID, onUnhandled, onAppMessage, onFrameLoad, onFrameFailed, onPageEnded }: AppFrameProps): React.JSX.Element {
  const { colors } = useTheme()
  const ref = useRef<React.ComponentRef<typeof WebView>>(null)
  const canGoBack = useRef(false)
  // Hidden under a shell page the frame answers no Back (planning#1267).
  const shown = useFrameShown()
  const frameOrigin = useMemo(() => frameOriginOf(uri), [uri])
  const guardedInjection = useMemo(() => originGuardedScript(injectedBefore, frameOrigin), [injectedBefore, frameOrigin])

  useEffect(() => {
    if (Platform.OS !== 'android' || !shown) return undefined
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!canGoBack.current) return false
      ref.current?.goBack()
      return true
    })
    return () => sub.remove()
  }, [shown])

  // The drawer reaches the page through the channel while this frame is mounted.
  useEffect(
    () => bridgeChannel.attach((message) => ref.current?.injectJavaScript(deliverToPageScript(message))),
    [],
  )

  // The top strip's Back walks the page's own history.
  useEffect(
    () =>
      shown
        ? frameController.attach(async () => {
            if (!canGoBack.current) return false
            ref.current?.goBack()
            return true
          })
        : undefined,
    [shown],
  )

  const external = useCallback(
    (url: string, what: 'download' | 'external'): void => {
      onUnhandled?.(what)
      Linking.openURL(url).catch((e: unknown) => {
        log.warn('apps', 'app frame could not hand a link to the system', { error: e instanceof Error ? e.message : String(e) })
      })
    },
    [onUnhandled],
  )

  return (
    <View style={[styles.fill, { backgroundColor: colors.background }]} testID={testID}>
      <WebView
        key={reloadKey}
        ref={ref}
        source={{ uri }}
        style={[styles.fill, { backgroundColor: colors.background }]}
        originWhitelist={frameOrigin === null ? [] : [frameOrigin]}
        injectedJavaScriptBeforeContentLoaded={guardedInjection}
        injectedJavaScriptBeforeContentLoadedForMainFrameOnly
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onNavigationStateChange={(nav: WebViewNavigation) => {
          canGoBack.current = nav.canGoBack
          // Path only: a handoff URL carries a one-time code in its query.
          log.info('apps', 'app frame navigation', { appId, path: pathOnly(nav.url), loading: nav.loading })
        }}
        onShouldStartLoadWithRequest={(request) => {
          const decision = navigationDecision(request.url, frameOrigin)
          // A stay is already logged by onNavigationStateChange; only a leaving request is.
          if (decision === 'stay') return true
          log.info('apps', 'app frame navigation request', { appId, path: pathOnly(request.url), decision })
          if (decision === 'external') external(request.url, 'external')
          return false
        }}
        onMessage={(e) => onAppMessage?.(e.nativeEvent.data)}
        onLoadEnd={(e) => {
          log.info('apps', 'app frame load ended', { appId, path: pathOnly(e.nativeEvent.url) })
          onFrameLoad?.()
        }}
        onFileDownload={({ nativeEvent }) => external(nativeEvent.downloadUrl, 'download')}
        onContentProcessDidTerminate={() => onPageEnded?.()}
        onRenderProcessGone={() => onPageEnded?.()}
        onError={(e) => {
          log.warn('apps', 'app frame failed to load', { appId, description: e.nativeEvent.description })
          onFrameFailed?.()
        }}
        onHttpError={(e) => {
          log.warn('apps', 'app frame page refused', { appId, path: pathOnly(e.nativeEvent.url), status: e.nativeEvent.statusCode })
          onFrameFailed?.()
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
