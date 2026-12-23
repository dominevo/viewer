/**
 * @vitest-environment jsdom
 *
 * The Library's unconfirmed rows: asked per the switch, merged under the
 * confirmed feed without reaching deeper than it, and a failure is a flag, not
 * an empty list.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { EventsTrackRow } from '../../../shared/events/events-track-row.js'

const calls: Array<Record<string, unknown>> = []
let pages: Array<() => Promise<unknown>> = []

vi.mock('../cap-query.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../cap-query.js')>()
  return {
    ...orig,
    capQuery: async (_c: unknown, _cap: string, _m: string, input: Record<string, unknown>) => {
      calls.push(input)
      const next = pages[calls.length - 1] ?? (async () => ({ tracks: [], nextCursor: null }))
      return next()
    },
  }
})

const { refreshEventsFeeds } = await import('../../events/events-feed-registry.js')
const { useDiscardedFeed, mergeDiscardedRows, parseDiscardedPage, foldNewestPage } = await import('../use-discarded-feed.js')

const DISCARD = { reason: 'scored-below-threshold', notified: false, collapsedCount: 1 }
function raw(id: string, lastSeen: number, discard: object | null = DISCARD): Record<string, unknown> {
  return { trackId: id, deviceId: 101, className: 'person', firstSeen: lastSeen - 10, lastSeen, ...(discard !== null ? { discard } : {}) }
}
function row(id: string, lastSeen: number): EventsTrackRow {
  return {
    trackId: id, deviceId: 101, cameraName: 'Kitchen', className: 'person', firstSeen: lastSeen - 10, lastSeen,
    state: 'closed', active: false, zonesVisited: [], zoneNames: [], classes: ['person'], audioLabels: [], bestEventId: id,
  }
}
const NAMES = new Map<number, string>([[101, 'Kitchen']])

describe('parseDiscardedPage / mergeDiscardedRows', () => {
  it('drops a row without a discard record', () => {
    const page = parseDiscardedPage({ tracks: [raw('d1', 50), raw('plain', 60, null)], nextCursor: 'c' }, NAMES)
    expect(page.rows.map((r) => r.trackId)).toEqual(['d1'])
    expect(page.nextCursor).toBe('c')
  })

  it('merges newest first, confirmed winning a clash', () => {
    const ghost = parseDiscardedPage({ tracks: [raw('d1', 55), raw('c1', 40)] }, NAMES).rows
    const out = mergeDiscardedRows([row('c1', 40), row('c2', 70)], ghost, 'exhausted')
    expect(out.map((r) => r.trackId)).toEqual(['c2', 'd1', 'c1'])
    expect(out.find((r) => r.trackId === 'c1')?.discard).toBeUndefined()
  })

  it('does not reach below the confirmed floor while the confirmed feed has more', () => {
    const ghost = parseDiscardedPage({ tracks: [raw('deep', 5), raw('near', 55)] }, NAMES).rows
    expect(mergeDiscardedRows([row('c1', 40)], ghost, 'more').map((r) => r.trackId)).toEqual(['near', 'c1'])
    expect(mergeDiscardedRows([row('c1', 40)], ghost, 'exhausted').map((r) => r.trackId)).toEqual(['near', 'c1', 'deep'])
  })
})

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { readonly children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children)
  }
}

let client: QueryClient
beforeEach(() => {
  calls.length = 0
  pages = []
  client = new QueryClient()
})
afterEach(() => {
  cleanup()
  client.clear()
})

function run(showUnconfirmed: boolean, confirmed: readonly EventsTrackRow[] = [row('c1', 40)], tail: 'more' | 'exhausted' = 'exhausted') {
  return renderHook(
    () =>
      useDiscardedFeed({
        enabled: true, client: {}, deviceIds: [101, 102], showUnconfirmed, sinceMs: 0, untilMs: undefined,
        nameById: NAMES, confirmed, tail, screenActive: true,
      }),
    { wrapper: wrapper(client) },
  )
}

describe('useDiscardedFeed', () => {
  it('OFF asks for the notified ones only, ON asks for all', async () => {
    pages = [async () => ({ tracks: [raw('d1', 50)], nextCursor: null })]
    const off = run(false)
    await waitFor(() => expect(off.result.current.rows.length).toBe(1))
    expect(calls[0]).toMatchObject({ notifiedOnly: true })
    cleanup(); client.clear(); calls.length = 0
    pages = [async () => ({ tracks: [raw('d1', 50)], nextCursor: null })]
    const on = run(true)
    await waitFor(() => expect(on.result.current.rows.length).toBe(1))
    expect(calls[0]).not.toHaveProperty('notifiedOnly')
  })

  it('keeps paging until the unconfirmed rows reach the confirmed floor, then stops', async () => {
    pages = [
      async () => ({ tracks: [raw('d1', 90)], nextCursor: 'c1' }),
      async () => ({ tracks: [raw('d2', 30)], nextCursor: 'c2' }),
      async () => ({ tracks: [raw('d3', 10)], nextCursor: null }),
    ]
    const { result } = run(true, [row('c1', 40)], 'more')
    await waitFor(() => expect(result.current.rows.map((r) => r.trackId)).toEqual(['d1', 'd2']))
    expect(calls).toHaveLength(2)
    expect(calls[1]).toMatchObject({ cursor: 'c1' })
  })

  it('a failed read is a flag, never an empty answer', async () => {
    pages = [async () => { throw new Error('boom') }]
    const { result } = run(true)
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.rows).toEqual([])
  })

  it('an older hub is quiet: no rows, no failure', async () => {
    pages = [async () => { throw Object.assign(new Error('No procedure found on path'), { data: { code: 'NOT_FOUND' } }) }]
    const { result } = run(true)
    await waitFor(() => expect(calls).toHaveLength(1))
    await waitFor(() => expect(client.isFetching()).toBe(0))
    expect(result.current.failed).toBe(false)
    expect(result.current.rows).toEqual([])
  })

  it('an exhausted confirmed tail does not walk older pages by itself; loadMore does', async () => {
    pages = [
      async () => ({ tracks: [raw('d1', 90)], nextCursor: 'c1' }),
      async () => ({ tracks: [raw('d2', 30)], nextCursor: null }),
    ]
    const { result } = run(true, [row('c1', 40)], 'exhausted')
    await waitFor(() => expect(result.current.rows.map((r) => r.trackId)).toEqual(['d1']))
    await new Promise((r) => setTimeout(r, 30))
    expect(calls).toHaveLength(1)
    expect(result.current.hasMore).toBe(true)
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.rows.map((r) => r.trackId)).toEqual(['d1', 'd2']))
    expect(calls[1]).toMatchObject({ cursor: 'c1' })
  })

  it('refresh reads only the newest page and keeps the older pages', async () => {
    pages = [
      async () => ({ tracks: [raw('d1', 90)], nextCursor: 'c1' }),
      async () => ({ tracks: [raw('d2', 30)], nextCursor: null }),
      async () => ({ tracks: [raw('d0', 120), raw('d1', 90)], nextCursor: 'c1' }),
    ]
    const { result } = run(true, [row('c1', 40)], 'more')
    await waitFor(() => expect(result.current.rows.map((r) => r.trackId)).toEqual(['d1', 'd2']))
    await act(async () => { await result.current.refresh() })
    expect(calls).toHaveLength(3)
    expect(calls[2]).not.toHaveProperty('cursor')
    await waitFor(() => expect(result.current.rows.map((r) => r.trackId)).toEqual(['d0', 'd1', 'd2']))
  })

  it('a new head after a gap replaces the walk instead of leaving a hole', () => {
    const page = (ids: string[], next: string | null) => ({ rows: ids.map((i) => row(i, 10)), nextCursor: next, unsupported: false })
    const out = foldNewestPage({ pages: [page(['a'], 'c1'), page(['b'], null)], pageParams: [undefined, 'c1'] }, page(['x', 'y'], 'cx'))
    expect(out.pages).toHaveLength(1)
    expect(out.pages[0]?.rows.map((r) => r.trackId)).toEqual(['x', 'y'])
  })

  it('a registered feed refresh (the confirmed feed cadence) re-reads the newest page', async () => {
    pages = [
      async () => ({ tracks: [raw('d1', 90)], nextCursor: null }),
      async () => ({ tracks: [raw('d9', 100), raw('d1', 90)], nextCursor: null }),
    ]
    const { result } = run(true, [row('c1', 40)], 'exhausted')
    await waitFor(() => expect(result.current.rows).toHaveLength(1))
    act(() => refreshEventsFeeds('test', Date.now() + 10 * 60_000))
    await waitFor(() => expect(result.current.rows.map((r) => r.trackId)).toEqual(['d9', 'd1']))
  })
})
