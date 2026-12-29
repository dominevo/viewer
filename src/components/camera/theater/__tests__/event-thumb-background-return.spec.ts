/**
 * @vitest-environment jsdom
 *
 * An event tile keeps its picture while the socket is closed for the background (planning#1531).
 *
 * A tile's still is a plain HTTP GET: it needs nothing from the WebSocket. The address was built
 * only while the connection read `connected`, so the departure (the app closes its socket,
 * `background-suspend.ts`) took the source away from every tile on screen and the return loaded
 * each one again. Rendered for real; only the connection context and the server are stubs.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'

import { EXPO_IMAGE_TESTID_PREFIX } from '../../../../testing/native-stubs/expo-image.js'
import type { ObjectEvent } from '../../../../timeline/event-cluster.js'

// The tile is memoised: the stubbed connection is a store it subscribes to, as it does to the real context.
const conn = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const store = {
    state: 'connected',
    set(next: string): void {
      store.state = next
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
  return store
})
vi.mock('../../../../app/ServerProvider.js', () => ({
  useServer: (): { token: string | null; server: { serverUrl: string } } => ({ token: 'tok', server: { serverUrl: 'https://hub' } }),
}))
vi.mock('../../../../connection/ConnectionProvider.js', async () => {
  const { useSyncExternalStore } = await import('react')
  const controller = { getSystem: () => ({ serverUrl: 'https://hub' }) }
  return {
    useConnection: (): { controller: typeof controller; state: string } => ({
      controller,
      state: useSyncExternalStore(conn.subscribe, () => conn.state),
    }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: (): { t: (key: string) => string } => ({ t: (key: string) => key }),
}))

const { EventThumb } = await import('../EventThumb.js')
const { ThemeProvider } = await import('../../../../theme/theme-provider.js')

const SERVED = '/addon/provider-a/clip-thumb/592/still.jpg'
const CLIP_EVENT: ObjectEvent = {
  id: 'native:592:still',
  deviceId: 107,
  timestamp: 1789939024515,
  className: 'native',
  thumbnailUrl: SERVED,
}
const TRACK_EVENT: ObjectEvent = { id: 'track-1', deviceId: 107, timestamp: 1789939024515, className: 'person', trackId: 'track-1' }

function Host({ event }: { readonly event: ObjectEvent }): React.ReactElement {
  return React.createElement(ThemeProvider, null, React.createElement(EventThumb, { event, width: 160, height: 90 }))
}

function imageSources(container: HTMLElement): readonly string[] {
  return [...container.querySelectorAll(`[data-testid^="${EXPO_IMAGE_TESTID_PREFIX}http"]`)].map((n) => n.getAttribute('data-testid') ?? '')
}

function move(state: string): void {
  act(() => conn.set(state))
}

beforeEach(() => {
  conn.set('connected')
})
afterEach(cleanup)

describe('EventThumb across a background and return', () => {
  it('a served still keeps its source while the socket is closed', () => {
    const view = render(React.createElement(Host, { event: CLIP_EVENT }))
    const before = imageSources(view.container)
    expect(before.length).toBeGreaterThan(0)
    move('connecting')
    expect(imageSources(view.container)).toEqual(before)
    move('connected')
    expect(imageSources(view.container)).toEqual(before)
  })

  it('a track tile keeps its data-plane source while the socket is closed', () => {
    const view = render(React.createElement(Host, { event: TRACK_EVENT }))
    const before = imageSources(view.container)
    expect(before.length).toBeGreaterThan(0)
    move('connecting')
    expect(imageSources(view.container)).toEqual(before)
  })
})
