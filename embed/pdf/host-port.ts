/** host-port — how the page talks to the app: a WebView's bridge on a phone, the parent window on the web. */
import type { PdfHostMessage, PdfPageMessage } from '../../shared/pdf/pdf-messages.js'

interface NativeBridge {
  postMessage(text: string): void
}

declare global {
  interface Window {
    ReactNativeWebView?: NativeBridge
  }
}

export interface HostPort {
  post(message: PdfPageMessage): void
  listen(onMessage: (message: PdfHostMessage) => void, onBytes: (bytes: ArrayBuffer) => void): void
}

export function openHostPort(): HostPort {
  const native = window.ReactNativeWebView
  return {
    post(message) {
      const text = JSON.stringify(message)
      // The parent's origin is unknown to a sandboxed frame, and nothing said here is a secret.
      if (native !== undefined) native.postMessage(text)
      else window.parent.postMessage(text, '*')
    },
    listen(onMessage, onBytes) {
      const read = (event: MessageEvent<unknown>): void => {
        if (native === undefined && event.source !== window.parent) return
        if (event.data instanceof ArrayBuffer) onBytes(event.data)
        else if (typeof event.data === 'string') {
          const message: PdfHostMessage = JSON.parse(event.data)
          onMessage(message)
        }
      }
      window.addEventListener('message', read)
      // Android's WebView hands the app's messages to the document.
      document.addEventListener('message', (event) => {
        if (event instanceof MessageEvent) read(event)
      })
    },
  }
}

export function bytesFromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}
