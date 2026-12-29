/**
 * @vitest-environment jsdom
 *
 * A picture that failed is asked for again when there is a reason to (planning#1531).
 *
 * The hub address is now held across a closed socket, so a picture can be asked at the previous
 * address while the connection is coming back. Its failure must not outlive that: another address,
 * or a return to connected at the same one, starts one new request. Rendered for real; only the
 * connection context and the server are stubs, and the image stub fails what the test names.
 */
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook, type RenderResult } from '@testing-library/react'

import { EXPO_IMAGE_TESTID_PREFIX, failExpoImageWhen, resetExpoImageFailures } from '../../../../testing/native-stubs/expo-image.js'
import type { ObjectEvent } from '../../../../timeline/event-cluster.js'

const OLD = 'https://hub-old.test'
const NEW = 'https://hub-new.test'

// Memoised components subscribe to the stubbed connection as they do to the real context.
const conn = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const store = {
    snapshot: { state: 'connected', url: 'https://hub-old.test' },
    set(state: string, url?: string): void {
      store.snapshot = { state, url: url ?? store.snapshot.url }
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
  useServer: (): { token: string | null; server: { serverUrl: string } } => ({ token: 'tok', server: { serverUrl: 'https://hub-old.test' } }),
}))
vi.mock('../../../../connection/ConnectionProvider.js', async () => {
  const { useSyncExternalStore } = await import('react')
  const controller = { getSystem: () => ({ serverUrl: conn.snapshot.url }) }
  return {
    useConnection: (): { controller: typeof controller; state: string } => ({
      controller,
      state: useSyncExternalStore(conn.subscribe, () => conn.snapshot).state,
    }),
  }
})
vi.mock('react-i18next', () => ({
  useTranslation: (): { t: (key: string) => string } => ({ t: (key: string) => key }),
}))

const { EventThumb } = await import('../EventThumb.js')
const { ExportFramePreview } = await import('../ExportFramePreview.js')
const { TrackMediaGallery } = await import('../detail/TrackMediaGallery.js')
const { ThemeProvider } = await import('../../../../theme/theme-provider.js')
const { useHeldHubUrl, useHubReturns } = await import('../../../../connection/use-held-hub-url.js')

// A track tile: its picture comes from the data plane through `useEventMedia`.
const TRACK_EVENT: ObjectEvent = { id: 'track-1', deviceId: 107, timestamp: 1789939024515, className: 'person', trackId: 'track-1' }

type Surface = () => React.ReactElement
const SURFACES: readonly (readonly [string, Surface])[] = [
  ['an event tile', () => React.createElement(EventThumb, { event: TRACK_EVENT, width: 160, height: 90 })],
  ['an export still', () => React.createElement(ExportFramePreview, { deviceId: 107, atMs: 1789939024515, caption: 'start' })],
  [
    'a track media tile',
    () =>
      React.createElement(TrackMediaGallery, {
        deviceId: 107,
        // The active item is a scene with no frame: the only HTTP picture on screen is the strip tile.
        items: [
          { id: 'scene-1', kind: 'scene', timestamp: 1, sceneKey: 'none' },
          { id: 'media-1', kind: 'media', timestamp: 2, mediaKey: '/media/file-1.jpg', mediaKind: 'crop' },
        ],
        sceneByKey: new Map(),
        activeIndex: 0,
        onActiveIndexChange: () => undefined,
        width: 320,
        height: 180,
      }),
  ],
]

function mount(surface: Surface): RenderResult {
  return render(React.createElement(ThemeProvider, null, surface()))
}

function sources(view: RenderResult, origin: string): readonly string[] {
  return [...view.container.querySelectorAll(`[data-testid^="${EXPO_IMAGE_TESTID_PREFIX}${origin}"]`)].map((n) => n.getAttribute('data-testid') ?? '')
}

/** Let the image stub report (it does on a later tick) and the surface draw what follows. */
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

beforeEach(() => {
  conn.set('connected', OLD)
})
afterEach(() => {
  cleanup()
  resetExpoImageFailures()
})

describe.each(SURFACES)('%s whose picture failed', (_name, surface) => {
  it('asks again at the new address when the hub is reached at another one', async () => {
    failExpoImageWhen((uri) => uri.startsWith(OLD))
    const view = mount(surface)
    expect(sources(view, OLD).length).toBeGreaterThan(0)
    await settle()
    expect(sources(view, OLD)).toEqual([])
    act(() => conn.set('connected', NEW))
    await settle()
    expect(sources(view, NEW).length).toBeGreaterThan(0)
  })

  it('asks again at the same address when the connection returns', async () => {
    failExpoImageWhen(() => true)
    const view = mount(surface)
    await settle()
    expect(sources(view, OLD)).toEqual([])
    resetExpoImageFailures()
    act(() => conn.set('connecting'))
    await settle()
    expect(sources(view, OLD)).toEqual([])
    act(() => conn.set('connected'))
    await settle()
    expect(sources(view, OLD).length).toBeGreaterThan(0)
  })

  it('does not ask again for a render alone', async () => {
    failExpoImageWhen(() => true)
    const view = mount(surface)
    await settle()
    resetExpoImageFailures()
    view.rerender(React.createElement(ThemeProvider, null, surface()))
    await settle()
    expect(sources(view, OLD)).toEqual([])
  })
})

describe('an event tile showing its recovery picture', () => {
  // The primary is really gone (about a third of the tiles on a measured camera): the tile shows the
  // visit's own picture instead, and nothing about a return may send it back to the dead address.
  const RECOVERED: ObjectEvent = { ...TRACK_EVENT, mediaFallbackId: 'fallback-9' }
  const isPrimary = (uri: string): boolean => uri.includes('track-1')
  const tile: Surface = () => React.createElement(EventThumb, { event: RECOVERED, width: 160, height: 90 })

  async function mountRecovered(asked: string[]): Promise<RenderResult> {
    failExpoImageWhen((uri) => {
      asked.push(uri)
      return isPrimary(uri)
    })
    const view = mount(tile)
    await settle()
    expect(sources(view, OLD).some((uri) => uri.includes('fallback-9'))).toBe(true)
    return view
  }

  it('asks nothing and changes nothing on a return to connected', async () => {
    const asked: string[] = []
    const view = await mountRecovered(asked)
    const before = view.container.innerHTML
    const askedBefore = asked.length
    act(() => conn.set('connecting'))
    await settle()
    expect(view.container.innerHTML).toBe(before)
    act(() => conn.set('connected'))
    await settle()
    expect(view.container.innerHTML).toBe(before)
    expect(asked.length).toBe(askedBefore)
  })

  it('stays on the recovery picture when the hub is reached at another address', async () => {
    const asked: string[] = []
    const view = await mountRecovered(asked)
    const askedBefore = asked.length
    act(() => conn.set('connected', NEW))
    await settle()
    expect(sources(view, NEW).some((uri) => uri.includes('fallback-9'))).toBe(true)
    // One request, for the picture already on screen at its new address: the dead primary is not asked again.
    expect(asked.slice(askedBefore).filter(isPrimary)).toEqual([])
  })

  it('starts one new attempt from the recovery picture when both had failed', async () => {
    const asked: string[] = []
    failExpoImageWhen((uri) => {
      asked.push(uri)
      return true
    })
    const view = mount(tile)
    await settle()
    expect(sources(view, OLD)).toEqual([])
    const askedBefore = asked.length
    failExpoImageWhen((uri) => {
      asked.push(uri)
      return isPrimary(uri)
    })
    act(() => conn.set('connecting'))
    act(() => conn.set('connected'))
    await settle()
    expect(asked.slice(askedBefore).filter(isPrimary)).toEqual([])
    expect(sources(view, OLD).some((uri) => uri.includes('fallback-9'))).toBe(true)
  })
})

describe('useHeldHubUrl', () => {
  it('holds the address while the socket is closed and adopts the one the return lands on', () => {
    const hook = renderHook(() => useHeldHubUrl())
    expect(hook.result.current).toBe(OLD)
    act(() => conn.set('connecting', NEW))
    // Not adopted yet: an address is learnt from a connected state only.
    expect(hook.result.current).toBe(OLD)
    act(() => conn.set('connected', NEW))
    expect(hook.result.current).toBe(NEW)
    act(() => conn.set('disconnected'))
    expect(hook.result.current).toBe(NEW)
  })

  it('has no address before the first connected state', () => {
    conn.set('connecting', OLD)
    const hook = renderHook(() => useHeldHubUrl())
    expect(hook.result.current).toBeNull()
    act(() => conn.set('connected'))
    expect(hook.result.current).toBe(OLD)
  })
})

describe('useHubReturns', () => {
  it('counts each return to connected, and nothing else', () => {
    const hook = renderHook(() => useHubReturns())
    expect(hook.result.current).toBe(0)
    act(() => conn.set('connecting'))
    expect(hook.result.current).toBe(0)
    act(() => conn.set('connected'))
    expect(hook.result.current).toBe(1)
    act(() => conn.set('connected', NEW))
    expect(hook.result.current).toBe(1)
    act(() => conn.set('disconnected'))
    act(() => conn.set('connecting'))
    act(() => conn.set('connected'))
    expect(hook.result.current).toBe(2)
  })
})
