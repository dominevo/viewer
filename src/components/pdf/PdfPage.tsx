/**
 * PdfPage (phone) — the bundled page in a WebView of its own. It is read from the app's files, keeps nothing (no cache, no
 * storage, no cookies shared) and may not go anywhere else.
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import { Image, Platform, StyleSheet } from 'react-native'
import { WebView } from 'react-native-webview'

import pdfPageAsset from '../../../assets/pdf/pdf-page.html'
import { embedReadAccessUri } from '../../live/embed-source-uri.js'
import type { PdfPageProps } from './pdf-page-props.js'
import { isPdfPageAddress } from './pdf-page-security.js'

export function PdfPage({ onPort, onMessage, onBroken, background, testID }: PdfPageProps): React.JSX.Element | null {
  const web = useRef<React.ComponentRef<typeof WebView>>(null)
  const uri = useMemo(() => Image.resolveAssetSource(pdfPageAsset)?.uri ?? null, [])

  useEffect(() => {
    if (uri === null) {
      onBroken('the bundled page is missing')
      return
    }
    onPort({ send: (message) => web.current?.postMessage(JSON.stringify(message)) })
    return () => onPort(null)
  }, [uri, onPort, onBroken])

  // A file that needs too much memory ends the page's process, not the app's.
  const onGone = useCallback((): void => onBroken('the page process ended'), [onBroken])

  if (uri === null) return null
  const readAccess = embedReadAccessUri(uri)
  return (
    <WebView
      ref={web}
      testID={testID}
      source={{ uri }}
      {...(readAccess === null ? {} : { allowingReadAccessToURL: readAccess })}
      // Every address reaches the check below; a narrower list would hand the others to the system browser.
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => isPdfPageAddress(url, uri)}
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
      onError={(event) => onBroken(event.nativeEvent.description)}
      onContentProcessDidTerminate={onGone}
      onRenderProcessGone={onGone}
      style={[styles.fill, { backgroundColor: background }]}
      containerStyle={[styles.fill, { backgroundColor: background }]}
    />
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
