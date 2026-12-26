/**
 * @vitest-environment jsdom
 *
 * planning#1368 — both real hosts carry a gesture's name to the page and the page's words back, untouched.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import React from 'react'

import '../../app/i18n.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewMessage, injectedWebViewScripts } from '../../testing/webview-control.js'
import { LiveViewWebView } from '../LiveViewWebView.js'
import { LiveView as LiveViewWeb } from '../LiveView.web.js'
import type { LiveViewHandle, LiveViewProps } from '../live-view-types.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

const TAKEN = { type: 'timelineGesture', gesture: 'g1', deviceId: 7, pageMs: 12, step: 'taken' }
const READY = { type: 'liveOpen', step: 'ready', deviceId: 7, pageMs: 3 }

function frame(): HTMLIFrameElement {
  const el = document.querySelector('iframe')
  if (el === null) throw new Error('no iframe on screen')
  return el
}

const HOSTS = [
  {
    name: 'app',
    component: LiveViewWebView,
    say: (message: object) => act(() => emitWebViewMessage(message)),
    heard: (run: () => void): unknown[] => {
      const from = injectedWebViewScripts().length
      run()
      return injectedWebViewScripts().slice(from).filter((script) => script.includes('measureGesture'))
    },
    named: 'try{window.__dominevoEmbed.measureGesture("g1")}catch(e){}; true;',
    closed: 'try{window.__dominevoEmbed.measureGesture(null)}catch(e){}; true;',
  },
  {
    name: 'browser',
    component: LiveViewWeb,
    say: (message: object) =>
      act(() => {
        const { contentWindow, src } = frame()
        window.dispatchEvent(
          new MessageEvent('message', { data: message, source: contentWindow, origin: new URL(src, window.location.href).origin }),
        )
      }),
    heard: (run: () => void): unknown[] => {
      const target = frame().contentWindow
      if (target === null) throw new Error('the iframe has no window')
      const post = vi.spyOn(target, 'postMessage').mockImplementation(() => undefined)
      run()
      return post.mock.calls.map((call: readonly unknown[]) => call[0])
    },
    named: { type: 'embed-command', command: { kind: 'measureGesture', id: 'g1' } },
    closed: { type: 'embed-command', command: { kind: 'measureGesture', id: null } },
  },
] as const

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe.each(HOSTS)('the $name host', (host) => {
  const mount = (props: Partial<LiveViewProps>): React.RefObject<LiveViewHandle | null> => {
    const ref = React.createRef<LiveViewHandle>()
    mountScreen(React.createElement(host.component, { deviceId: 7, ...props, ref }))
    return ref
  }

  it('gives the page the name, and the end of it', () => {
    const ref = mount({})
    expect(host.heard(() => ref.current?.measureGesture('g1'))).toEqual([host.named])
    vi.restoreAllMocks()
    expect(host.heard(() => ref.current?.measureGesture(null))).toEqual([host.closed])
  })

  it('passes on what the page says about the gesture and about its own opening, and nothing it cannot read', () => {
    const pageReported = vi.fn()
    const openReported = vi.fn()
    mount({ timelineMeasure: { pageReported, openReported, pageIs: vi.fn() } })
    host.say(TAKEN)
    host.say({ ...TAKEN, step: 'elsewhere' })
    host.say(READY)
    expect(pageReported.mock.calls).toEqual([[TAKEN]])
    expect(openReported.mock.calls).toEqual([[READY]])
  })
})
