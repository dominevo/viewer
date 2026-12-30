/**
 * @vitest-environment jsdom
 *
 * The drag lock a device card's page takes is never left on: the bridge script is run against touches, and the native
 * host against a page that loads again or goes.
 */
import { act, cleanup } from '@testing-library/react'
import React, { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CONTROL_DRAG_BRIDGE_SCRIPT,
  endControlDrag,
  isControlDragActive,
  parseControlDragMessage,
} from '../../components/ui/control-drag-lock.js'
import { mountScreen } from '../../testing/mount.js'
import { emitWebViewLoadStart, emitWebViewMessage } from '../../testing/webview-control.js'
import { DeviceCardEmbed } from '../DeviceCardEmbed.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)
const hub = vi.hoisted(() => ({ url: 'http://hub.test:8080' as string | null }))
vi.mock('../../connection/use-live-hub-url.js', () => ({ useLiveHubUrl: () => hub.url }))

const posted: boolean[] = []

function touch(target: EventTarget, type: 'touchstart' | 'touchend' | 'touchcancel'): void {
  target.dispatchEvent(new Event(type, { bubbles: true }))
}

function slider(): HTMLElement {
  const control = document.createElement('div')
  control.setAttribute('role', 'slider')
  const thumb = document.createElement('span')
  control.appendChild(thumb)
  document.body.appendChild(control)
  return thumb
}

beforeAll(() => {
  Object.assign(window, {
    ReactNativeWebView: {
      postMessage: (raw: string) => {
        const drag = parseControlDragMessage(raw)
        if (drag !== null) posted.push(drag.active)
      },
    },
  })
  new Function(CONTROL_DRAG_BRIDGE_SCRIPT)()
})

beforeEach(() => {
  posted.splice(0)
})

afterEach(() => {
  cleanup()
  document.body.replaceChildren()
  while (isControlDragActive()) endControlDrag()
})

describe('the page bridge', () => {
  it.each(['touchend', 'touchcancel'] as const)('releases on %s of a control the page removed during the drag', (end) => {
    const thumb = slider()
    touch(thumb, 'touchstart')
    thumb.parentElement?.remove()
    touch(thumb, end)
    expect(posted).toEqual([true, false])
  })

  it('posts one release for a drag that ends on a control still there', () => {
    const thumb = slider()
    for (let i = 0; i < 2; i += 1) {
      touch(thumb, 'touchstart')
      touch(thumb, 'touchend')
    }
    expect(posted).toEqual([true, false, true, false])
  })

  it('is released after a second finger came and went', () => {
    const thumb = slider()
    const elsewhere = document.body.appendChild(document.createElement('div'))
    touch(thumb, 'touchstart')
    touch(elsewhere, 'touchstart')
    touch(elsewhere, 'touchend')
    touch(thumb, 'touchend')
    expect(posted.at(-1)).toBe(false)
  })
})

describe('the native card host', () => {
  const claim = (): void => act(() => emitWebViewMessage({ type: 'control-drag', active: true }))
  const mount = (): ReturnType<typeof mountScreen> =>
    mountScreen(React.createElement(DeviceCardEmbed, { deviceId: 3, bottomInset: 0 }))

  it('gives the claim up when the page loads again in mid-drag', () => {
    mount()
    claim()
    expect(isControlDragActive()).toBe(true)
    act(() => emitWebViewLoadStart())
    expect(isControlDragActive()).toBe(false)
  })

  it('gives the claim up when it unmounts in mid-drag', () => {
    const view = mount()
    claim()
    view.unmount()
    expect(isControlDragActive()).toBe(false)
  })

  it('gives the claim up when its web view is taken away in mid-drag', () => {
    let redraw: () => void = () => undefined
    function Host(): React.JSX.Element {
      const [, setTick] = useState(0)
      redraw = () => setTick((n) => n + 1)
      return React.createElement(DeviceCardEmbed, { deviceId: 3, bottomInset: 0 })
    }
    mountScreen(React.createElement(Host))
    claim()
    hub.url = null
    act(() => redraw())
    hub.url = 'http://hub.test:8080'
    expect(isControlDragActive()).toBe(false)
  })

  it('takes the claim again after a reload', () => {
    mount()
    claim()
    act(() => emitWebViewLoadStart())
    claim()
    expect(isControlDragActive()).toBe(true)
  })
})
