/** PdfPage (web) — the bundled page in a frame that has scripts and nothing else: no cookie, no storage, no reach into the app. */
import React, { useEffect, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

import pdfPageAsset from '../../../assets/pdf/pdf-page.html'
import type { PdfPageProps } from './pdf-page-props.js'
import { PDF_FRAME_SANDBOX } from './pdf-page-security.js'
import { webAssetUri } from './web-asset-uri.js'

export function PdfPage({ onPort, onMessage, onBroken, background, testID }: PdfPageProps): React.JSX.Element {
  const frame = useRef<HTMLIFrameElement | null>(null)
  const loads = useRef(0)
  const uri = webAssetUri(pdfPageAsset)

  useEffect(() => {
    if (uri === null) {
      onBroken('the bundled page is missing')
      return
    }
    const listen = (event: MessageEvent<unknown>): void => {
      // Only the frame drawn here: any other window may post to this one.
      if (event.source !== null && event.source === frame.current?.contentWindow) onMessage(event.data)
    }
    window.addEventListener('message', listen)
    // The frame's origin is opaque, so `*` is the only target; it goes to that one frame.
    const post = (data: string | ArrayBuffer, transfer: Transferable[] = []): void => frame.current?.contentWindow?.postMessage(data, '*', transfer)
    onPort({
      send: (message) => post(JSON.stringify(message)),
      sendBytes: (bytes) => {
        const copy = new Uint8Array(bytes).buffer
        post(copy, [copy])
      },
    })
    return () => {
      window.removeEventListener('message', listen)
      onPort(null)
    }
  }, [uri, onPort, onMessage, onBroken])

  return (
    <View style={[styles.fill, { backgroundColor: background }]}>
      {uri === null
        ? null
        : React.createElement('iframe', {
            ref: frame,
            src: uri,
            sandbox: PDF_FRAME_SANDBOX,
            // The page never goes anywhere: a second document in the frame is not ours, and gets no word from the app.
            onLoad: () => {
              loads.current += 1
              if (loads.current > 1) onBroken('the frame left its page')
            },
            referrerPolicy: 'no-referrer',
            title: 'PDF',
            width: '100%',
            height: '100%',
            style: FRAME_STYLE,
            'data-testid': testID,
          })}
    </View>
  )
}

const FRAME_STYLE = { border: 'none', display: 'block' } as const
const styles = StyleSheet.create({ fill: { flex: 1 } })
