/**
 * @vitest-environment jsdom
 *
 * planning#1368 — a player asked to open on a clip hands the clip to its page before the page dials anything, in the
 * app and in the browser.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { LiveView as LiveViewWeb } from '../LiveView.web.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
const surface = vi.hoisted(() => ({ config: '' }))
vi.mock('react-native-webview', async () => {
  const react = await import('react')
  const WebView = react.forwardRef((props: { injectedJavaScriptBeforeContentLoaded?: string }, _ref) => {
    surface.config = props.injectedJavaScriptBeforeContentLoaded ?? ''
    return null
  })
  return { WebView, default: WebView }
})
afterEach(cleanup)

const PROPS = { deviceId: 7, initialClip: { clipId: 'file-1', provider: 'recorder', profile: 'mid' } }
const FIELDS = ['"initialClipId":"file-1"', '"initialClipProvider":"recorder"', '"initialClipProfile":"mid"']

it('the app', () => {
  mountScreen(React.createElement(LiveViewWebView, PROPS))
  for (const field of FIELDS) expect(surface.config).toContain(field)
})

it('the browser', () => {
  mountScreen(React.createElement(LiveViewWeb, PROPS))
  const frame = document.querySelector('iframe')
  if (frame === null || frame.contentWindow === null) throw new Error('no iframe on screen')
  const post = vi.spyOn(frame.contentWindow, 'postMessage')
  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'embed-ready', mode: 'player' },
        source: frame.contentWindow,
        origin: new URL(frame.src, window.location.href).origin,
      }),
    )
  })
  const told = JSON.stringify(post.mock.calls)
  for (const field of FIELDS) expect(told).toContain(field)
})
