/**
 * @vitest-environment jsdom
 *
 * The unconfirmed read rides beside the confirmed walk: it widens the list, and
 * when it fails it never takes the confirmed tracks down with it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const calls: Array<{ method: string; input: Record<string, unknown> }> = []
let discardedAnswer: () => Promise<unknown> = async () => []

const CONFIRMED = { trackId: 'c1', deviceId: 7, className: 'person', firstSeen: 1_000, lastSeen: 1_050 }
const GHOST = {
  trackId: 'g1', deviceId: 7, className: 'person', firstSeen: 2_000, lastSeen: 2_050,
  discard: { reason: 'scored-below-threshold', bestScore: 0.5, appliedMinConfidence: 0.6, notified: false, collapsedCount: 1 },
}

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
    capQuery: async (_c: unknown, _cap: string, method: string, input: Record<string, unknown>) => {
      calls.push({ method, input })
      return method === 'listTracks' ? [CONFIRMED] : discardedAnswer()
    },
  }
})

const { useDeviceTracks } = await import('../use-device-tracks.js')

const DAY = 86_400_000
const UNTIL = Date.UTC(2026, 0, 10)

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { readonly children: React.ReactNode }) {
    return React.createElement(QueryClientProvider, { client }, children)
  }
}

let client: QueryClient
beforeEach(() => {
  calls.length = 0
  discardedAnswer = async () => []
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  cleanup()
  client.clear()
})

function run(showUnconfirmed: boolean) {
  return renderHook(
    () => useDeviceTracks(7, UNTIL - DAY, UNTIL, true, null, { pollLive: false, showUnconfirmed }),
    { wrapper: wrapper(client) },
  )
}

describe('useDeviceTracks with unconfirmed detections', () => {
  it('switch OFF asks the notified ones only; ON asks for all', async () => {
    discardedAnswer = async () => [GHOST]
    const off = run(false)
    await waitFor(() => expect(off.result.current.data?.length).toBe(2))
    expect(calls.find((c) => c.method === 'listDiscardedTracks')?.input).toMatchObject({ notifiedOnly: true })
    cleanup()
    calls.length = 0
    client.clear()
    const on = run(true)
    await waitFor(() => expect(on.result.current.data?.length).toBe(2))
    expect(calls.find((c) => c.method === 'listDiscardedTracks')?.input).not.toHaveProperty('notifiedOnly')
  })

  it('merges the unconfirmed item in, marked, beside the confirmed one', async () => {
    discardedAnswer = async () => [GHOST]
    const { result } = run(true)
    await waitFor(() => expect(result.current.data?.length).toBe(2))
    const byTrack = new Map((result.current.data ?? []).map((e) => [e.trackId, e]))
    expect(byTrack.get('c1')?.discard).toBeUndefined()
    expect(byTrack.get('g1')?.discard?.reason).toBe('scored-below-threshold')
    expect(result.current.discardedFailed).toBe(false)
  })

  it('a FAILED discarded read leaves the confirmed tracks on screen and says it failed', async () => {
    discardedAnswer = async () => {
      throw new Error('boom')
    }
    const { result } = run(true)
    await waitFor(() => expect(result.current.discardedFailed).toBe(true))
    expect(result.current.data?.map((e) => e.trackId)).toEqual(['c1'])
    expect(result.current.isError).toBe(false)
  })

  it('an older hub without the method gives today\'s timeline and no fault', async () => {
    discardedAnswer = async () => {
      throw Object.assign(new Error('No procedure found on path'), { data: { code: 'NOT_FOUND' } })
    }
    const { result } = run(true)
    await waitFor(() => expect(result.current.data?.map((e) => e.trackId)).toEqual(['c1']))
    expect(result.current.discardedFailed).toBe(false)
  })
})
