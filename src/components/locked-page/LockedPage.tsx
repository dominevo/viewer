/**
 * LockedPage (phone) — a bundled page that opens somebody else's file (a PDF, a photo), in a WebView of its own. It is read from the app's files, keeps nothing (no cache, no
 * storage, no cookies shared) and may not go anywhere else.
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import { Image, Platform, StyleSheet } from 'react-native'
import { WebView } from 'react-native-webview'

import type { LockedPageProps } from './locked-page-props.js'
import { isForeignAddress, isLockedPageAddress } from './locked-page-security.js'

export function LockedPage({ asset, onPort, onMessage, onBroken, background, testID }: LockedPageProps): React.JSX.Element | null {
  const web = useRef<React.ComponentRef<typeof WebView>>(null)
  const uri = useMemo(() => Image.resolveAssetSource(asset)?.uri ?? null, [asset])

  useEffect(() => {
    if (uri === null) {
      onBroken('the bundled page is missing', 'other')
      return
    }
    onPort({ send: (message) => web.current?.postMessage(JSON.stringify(message)) })
    return () => onPort(null)
  }, [uri, onPort, onBroken])

  // A file that needs too much memory ends the page's process, not the app's.
  const onGone = useCallback((): void => onBroken('the page process ended', 'process-ended'), [onBroken])

  if (uri === null) return null
  return (
    <WebView
      ref={web}
      testID={testID}
      source={{ uri }}
      // This one file, not its folder: the page is self-contained.
      allowingReadAccessToURL={uri}
      // Every address reaches the check below; a narrower list would hand the others to the system browser.
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => isLockedPageAddress(url, uri)}
      // Android goes on when the check above is not answered in time, so where the page ended up is looked at too.
      onNavigationStateChange={({ url }) => {
        if (isForeignAddress(url, uri)) onBroken('the page left its address', 'other')
      }}
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      allowFileAccess
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      // Android's incognito also deletes the cookies of the app's other web views.
      incognito={Platform.OS === 'ios'}
      cacheEnabled={false}
      domStorageEnabled={false}
      sharedCookiesEnabled={false}
      thirdPartyCookiesEnabled={false}
      geolocationEnabled={false}
      allowsLinkPreview={false}
      allowsBackForwardNavigationGestures={false}
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setBuiltInZoomControls={false}
      onMessage={(event) => onMessage(event.nativeEvent.data)}
      onError={(event) => onBroken(event.nativeEvent.description, 'other')}
      onContentProcessDidTerminate={onGone}
      onRenderProcessGone={onGone}
      style={[styles.fill, { backgroundColor: background }]}
      containerStyle={[styles.fill, { backgroundColor: background }]}
    />
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
