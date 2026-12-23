/**
 * @vitest-environment jsdom
 *
 * Opening a track by id (a link, a notification): a hub that has no such
 * CONFIRMED track is asked for a discarded one; a hub that FAILED to answer is
 * not a hub with no track, and is never asked the second question.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const calls: string[] = []
let answers: Record<string, () => Promise<unknown>> = {}

vi.mock('../../connection/ConnectionProvider.js', () => ({
  useConnection: () => ({
    controller: { getSystem: () => ({ trpcClient: {} }) },
    state: 'connected',
  }),
}))
vi.mock('../cap-query.js', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../cap-query.js')>()
  return {
    ...orig,
    capQuery: async (_c: unknown, _cap: string, method: string) => {
      calls.push(method)
      return (answers[method] ?? (async () => null))()
    },
  }
})

const { useTrackById } = await import('../use-track-by-id.js')

const GHOST = {
  trackId: 'g1', deviceId: 101, className: 'person', firstSeen: 1_000, lastSeen: 1_050,
  discard: { reason: 'below-detector-floor', notified: false, collapsedCount: 1 },
}
const REAL = { trackId: 'g1', deviceId: 101, className: 'person', firstSeen: 1_000, lastSeen: 1_050 }

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { readonly children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children)
  }
}

let client: QueryClient
beforeEach(() => {
  calls.length = 0
  answers = {}
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  cleanup()
  client.clear()
})

const open = () => renderHook(() => useTrackById(101, 'g1', 'Kitchen'), { wrapper: wrapper(client) })

describe('useTrackById — confirmed or discarded', () => {
  it('a confirmed track never asks for a discarded one', async () => {
    answers = { getTrack: async () => REAL }
    const { result } = open()
    await waitFor(() => expect(result.current.track?.trackId).toBe('g1'))
    expect(result.current.track?.discard).toBeUndefined()
    expect(calls).toEqual(['getTrack'])
  })

  it('getTrack answering null falls back to getDiscardedTrack', async () => {
    answers = { getTrack: async () => null, getDiscardedTrack: async () => GHOST }
    const { result } = open()
    await waitFor(() => expect(result.current.track?.discard?.reason).toBe('below-detector-floor'))
    expect(calls).toEqual(['getTrack', 'getDiscardedTrack'])
  })

  it('a FAILED getTrack is a failure, not a missing track: no fallback is tried', async () => {
    answers = { getTrack: async () => { throw new Error('boom') }, getDiscardedTrack: async () => GHOST }
    const { result } = open()
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.track).toBeNull()
    expect(calls).toEqual(['getTrack'])
  })

  it('an older hub without getDiscardedTrack is quietly "no such track"', async () => {
    answers = {
      getTrack: async () => null,
      getDiscardedTrack: async () => { throw Object.assign(new Error('No procedure found on path'), { data: { code: 'NOT_FOUND' } }) },
    }
    const { result } = open()
    await waitFor(() => expect(calls).toContain('getDiscardedTrack'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.track).toBeNull()
    expect(result.current.failed).toBe(false)
  })

  it('a discarded read that fails is a failure too', async () => {
    answers = { getTrack: async () => null, getDiscardedTrack: async () => { throw new Error('boom') } }
    const { result } = open()
    await waitFor(() => expect(result.current.failed).toBe(true))
  })

  it('a lookup that cannot be a discarded track never asks for one', async () => {
    answers = { getTrack: async () => null, getDiscardedTrack: async () => GHOST }
    const { result } = renderHook(() => useTrackById(101, 'g1', 'Kitchen', false), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.track).toBeNull()
    expect(calls).toEqual(['getTrack'])
  })
})
