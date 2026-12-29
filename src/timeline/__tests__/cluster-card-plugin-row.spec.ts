/**
 * @vitest-environment jsdom
 *
 * A plugin cluster is the camera's card: a scrollable row with ONE thumbnail per entry, and a hold on a
 * thumbnail is the host's own answer (`onLongPressEntry`). The menu and the clip's progress are drawn by whoever owns the entries.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { act, cleanup, fireEvent } from '@testing-library/react'

import { mountScreen } from '../../testing/mount.js'
import { setTestPlatform } from '../../testing/platform-control.js'
import { ClusterCard, type ClusterCardThumbArgs } from '../ClusterCard.js'
import { HOLD_MS, type HoldMenuArgs } from '../ClusterPill.js'
import { clusterByZoom, type ObjectEvent } from '../event-cluster.js'

vi.mock('../../connection/ConnectionProvider.js', async () =>
  (await import('../../testing/connection-stub.js')).connectionStubModule(),
)

beforeAll(() => setTestPlatform('web'))
afterAll(() => setTestPlatform('ios'))
afterEach(cleanup)

const T0 = Date.parse('2026-09-07T10:00:00Z')
const EVENTS: readonly ObjectEvent[] = [
  { id: 'a', trackId: 'ta', deviceId: 0, className: 'person', timestamp: T0 },
  { id: 'b', trackId: 'tb', deviceId: 0, className: 'person', timestamp: T0 - 2_000 },
  { id: 'c', trackId: 'tc', deviceId: 0, className: 'person', timestamp: T0 - 4_000 },
]

function mount(extra: Partial<React.ComponentProps<typeof ClusterCard>> = {}) {
  const [cluster] = clusterByZoom(EVENTS, { topMs: T0 + 1_000, zoomIndex: 0, sizePx: 200, gapPx: 8 })
  const seen: string[] = []
  mountScreen(
    React.createElement(ClusterCard, {
      cluster: cluster!,
      width: 360,
      onPress: () => undefined,
      renderThumb: ({ event }: ClusterCardThumbArgs) => {
        seen.push(event.id)
        return React.createElement('div', { 'data-testid': `thumb-${event.id}` })
      },
      captionFor: (event: ObjectEvent) => `entry ${event.id}`,
      ...extra,
    }),
    {},
  )
  return { cluster: cluster!, seen }
}

const pills = (): HTMLElement[] =>
  [...document.body.querySelectorAll<HTMLElement>('[role="button"]')].filter((n) => /^\d{1,2}[:.]\d{2}/.test(n.getAttribute('aria-label') ?? ''))

describe('plugin cluster card', () => {
  it('draws one thumbnail per entry of the cluster, each through renderThumb', () => {
    const { cluster, seen } = mount()
    expect(cluster.carouselEvents.length).toBe(3)
    expect(new Set(seen)).toEqual(new Set(['a', 'b', 'c']))
    expect(document.body.querySelector('[data-testid="thumb-b"]')).not.toBeNull()
  })

  it('a hold on a thumbnail calls onLongPressEntry with that entry', async () => {
    const onLongPressEntry = vi.fn()
    mount({ onLongPressEntry })
    fireEvent.mouseDown(pills()[1]!, { button: 0, buttons: 1 })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS + 100))
    })
    expect(onLongPressEntry).toHaveBeenCalledTimes(1)
    const held = (onLongPressEntry.mock.calls[0]![0] as ObjectEvent).id
    expect(pills()[1]!.getAttribute('aria-label')).toContain(`entry ${held}`)
  })

  it('the menu is the one its owner draws, closed with the pill and open on a hold; a host that answers holds has none', async () => {
    const renderHoldMenu = vi.fn(({ event, visible }: HoldMenuArgs) =>
      React.createElement('div', { 'data-testid': `menu-${event.id}`, 'data-open': String(visible) }),
    )
    mount({ renderHoldMenu })
    const menus = (open: boolean): number => document.body.querySelectorAll(`[data-testid^="menu-"][data-open="${open}"]`).length
    expect([menus(false), menus(true)]).toEqual([3, 0])
    fireEvent.mouseDown(pills()[1]!, { button: 0, buttons: 1 })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, HOLD_MS + 100))
    })
    expect([menus(false), menus(true)]).toEqual([2, 1])
    cleanup()
    mount({ renderHoldMenu, onLongPressEntry: () => undefined })
    expect(menus(false) + menus(true)).toBe(0)
  })

  it('the running clip is drawn by its owner, over the width of the card', () => {
    const renderClipProgress = vi.fn(() => React.createElement('div', { 'data-testid': 'progress' }))
    mount({ renderClipProgress })
    expect(renderClipProgress).not.toHaveBeenCalled()
    cleanup()
    const clipPlayback = { progress: { kind: 'known', fraction: 0.4 } } as const
    mount({ renderClipProgress, clipPlayback })
    expect(renderClipProgress).toHaveBeenCalledWith({ playback: clipPlayback, width: 360 })
    expect(document.body.querySelector('[data-testid="progress"]')).not.toBeNull()
  })
})
