/**
 * @vitest-environment jsdom
 *
 * A label the hub accepted is written into every cached copy of the row, so a
 * reopened detail (deep link, timeline, Library) reads the saved label instead
 * of the one it was first opened with.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import React from 'react'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { trackByIdQueryKey } from '../use-track-by-id.js'

vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({ controller: { getSystem: () => ({ trpcClient: {} }) }, state: 'connected' }),
}))
vi.mock('../cap-query.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../cap-query.js')>()
  return {
    ...orig,
    capMutateOrThrow: async (_c: unknown, _cap: string, _m: string, input: { label: string | null }) => ({
      discard: { reason: 'x', notified: false, collapsedCount: 1, ...(input.label !== null ? { label: input.label } : {}) },
    }),
  }
})

const { useLabelDiscarded } = await import('../use-label-discarded.js')

afterEach(cleanup)

const DISCARD = { reason: 'x', notified: false, collapsedCount: 1 }

describe('useLabelDiscarded cache publication', () => {
  it('writes the hub label into the by-id, timeline and Library caches; a reopen still has it', async () => {
    const client = new QueryClient()
    client.setQueryData(trackByIdQueryKey(101, 't1'), { trackId: 't1', deviceId: 101, discard: DISCARD })
    client.setQueryData(['v2', 'analytics', 'discarded-tracks', { a: 1 }], {
      kind: 'rows',
      events: [{ id: 't1', trackId: 't1', deviceId: 101, discard: DISCARD }, { id: 't2', trackId: 't2', deviceId: 101, discard: DISCARD }],
    })
    client.setQueryData(['v2', 'events-discarded', { b: 1 }], {
      pages: [{ rows: [{ trackId: 't1', deviceId: 101, discard: DISCARD }], nextCursor: null, unsupported: false }],
      pageParams: [undefined],
    })
    const wrapper = ({ children }: { readonly children: React.ReactNode }): React.ReactElement =>
      React.createElement(QueryClientProvider, { client }, children)
    const first = renderHook(() => useLabelDiscarded(101, 't1', undefined), { wrapper })
    act(() => first.result.current.toggle('was-real'))
    await waitFor(() => expect(first.result.current.label).toBe('was-real'))
    first.unmount()

    const byId = client.getQueryData<{ discard: { label?: string } }>(trackByIdQueryKey(101, 't1'))
    expect(byId?.discard.label).toBe('was-real')
    const timeline = client.getQueryData<{ events: { id: string; discard: { label?: string } }[] }>(['v2', 'analytics', 'discarded-tracks', { a: 1 }])
    expect(timeline?.events.find((e) => e.id === 't1')?.discard.label).toBe('was-real')
    expect(timeline?.events.find((e) => e.id === 't2')?.discard.label).toBeUndefined()
    const feed = client.getQueryData<{ pages: { rows: { discard: { label?: string } }[] }[] }>(['v2', 'events-discarded', { b: 1 }])
    expect(feed?.pages[0]?.rows[0]?.discard.label).toBe('was-real')

    // Reopen: the detail is seeded from the cached row, and shows the label.
    const reopened = renderHook(() => useLabelDiscarded(101, 't1', byId?.discard.label as 'was-real'), { wrapper })
    expect(reopened.result.current.label).toBe('was-real')
  })
})
