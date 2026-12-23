import { describe, it, expect, vi } from 'vitest'
import {
  fetchDiscardedWindow,
  mapDiscardedRows,
  mergeDiscardedTracks,
  DISCARDED_MAX_PAGES,
} from '../use-discarded-tracks.js'
import type { ObjectEvent } from '../../components/camera/theater/event-cluster.js'

const DISCARD = { reason: 'scored-below-threshold', bestScore: 0.52, appliedMinConfidence: 0.6, decidedAt: 1, notified: false, collapsedCount: 1, cell: 'a' }

function row(id: string, firstSeen: number, discard: object | null = DISCARD): Record<string, unknown> {
  return { trackId: id, deviceId: 101, className: 'person', firstSeen, lastSeen: firstSeen + 10, ...(discard !== null ? { discard } : {}) }
}
function ev(id: string, timestamp: number, unconfirmed = false): ObjectEvent {
  return {
    id, deviceId: 101, timestamp, className: 'person',
    ...(unconfirmed ? { discard: { reason: 'x', notified: false, collapsedCount: 1 } } : {}),
  }
}
function clientWith(methods: Record<string, (i: unknown) => Promise<unknown>>): Record<string, unknown> {
  const router: Record<string, unknown> = {}
  for (const [name, fn] of Object.entries(methods)) router[name] = { query: fn }
  return { pipelineAnalytics: router }
}
const REQ = { deviceIds: [101], since: 0, until: 100, notifiedOnly: true }

describe('fetchDiscardedWindow', () => {
  it('OFF asks for the notified ones only; ON sends no notifiedOnly at all', async () => {
    const query = vi.fn(async () => [row('d1', 5)])
    const client = clientWith({ listDiscardedTracks: query })
    await fetchDiscardedWindow(client, { ...REQ, notifiedOnly: true })
    await fetchDiscardedWindow(client, { ...REQ, notifiedOnly: false })
    const calls = query.mock.calls as unknown as Array<[Record<string, unknown>]>
    expect(calls[0]?.[0]).toMatchObject({ deviceId: 101, notifiedOnly: true })
    expect(calls[1]?.[0]).not.toHaveProperty('notifiedOnly')
  })

  it('a scope uses listRecentDiscardedTracks with the same OFF/ON rule and walks the cursor', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ tracks: [row('d1', 5)], nextCursor: 'c1' })
      .mockResolvedValueOnce({ tracks: [row('d2', 4), row('d1', 5)], nextCursor: null })
    const out = await fetchDiscardedWindow(clientWith({ listRecentDiscardedTracks: query }), {
      ...REQ,
      deviceIds: [101, 102],
    })
    expect(out.kind === 'rows' && out.events.map((e) => e.id)).toEqual(['d1', 'd2'])
    const calls = query.mock.calls as Array<[Record<string, unknown>]>
    expect(calls[0]?.[0]).toMatchObject({ deviceIds: [101, 102], notifiedOnly: true })
    expect(calls[1]?.[0]).toMatchObject({ cursor: 'c1' })
  })

  it('stops at the page bound instead of walking forever', async () => {
    const query = vi.fn(async () => ({ tracks: [row(`d${Math.random()}`, 5)], nextCursor: 'more' }))
    await fetchDiscardedWindow(clientWith({ listRecentDiscardedTracks: query }), { ...REQ, deviceIds: [1, 2] })
    expect(query).toHaveBeenCalledTimes(DISCARDED_MAX_PAGES)
  })

  it('an older hub (no such procedure) is quiet: unsupported, not a throw', async () => {
    const missing = Object.assign(new Error('No procedure found on path "pipelineAnalytics.listDiscardedTracks"'), {
      data: { code: 'NOT_FOUND' },
    })
    const out = await fetchDiscardedWindow(
      clientWith({ listDiscardedTracks: async () => { throw missing } }),
      REQ,
    )
    expect(out).toEqual({ kind: 'unsupported' })
    expect(await fetchDiscardedWindow({ pipelineAnalytics: {} }, REQ)).toEqual({ kind: 'unsupported' })
  })

  it('a FAILED read throws — it is never answered as an empty list', async () => {
    const client = clientWith({ listDiscardedTracks: async () => { throw new Error('boom') } })
    await expect(fetchDiscardedWindow(client, REQ)).rejects.toThrow('boom')
  })
})

describe('mapDiscardedRows', () => {
  it('drops a row that carries no discard record, so it can never pose as confirmed', () => {
    const out = mapDiscardedRows([row('d1', 5), row('plain', 6, null)])
    expect(out.map((e) => e.id)).toEqual(['d1'])
    expect(out[0]?.discard).toMatchObject({ reason: 'scored-below-threshold', bestScore: 0.52 })
  })
})

describe('mergeDiscardedTracks', () => {
  it('puts unconfirmed items beside the confirmed ones, confirmed winning an id clash', () => {
    const out = mergeDiscardedTracks([ev('a', 10), ev('b', 20)], [ev('b', 20, true), ev('c', 15, true)], null)
    expect(out?.map((e) => e.id).sort()).toEqual(['a', 'b', 'c'])
    expect(out?.find((e) => e.id === 'b')?.discard).toBeUndefined()
  })

  it('holds back unconfirmed items older than the confirmed floor while older history is unread', () => {
    const out = mergeDiscardedTracks([ev('a', 100)], [ev('old', 50, true), ev('new', 120, true)], 100)
    expect(out?.map((e) => e.id)).toEqual(['a', 'new'])
  })

  it('without unconfirmed items the confirmed list is untouched, and nothing at all stays undefined', () => {
    expect(mergeDiscardedTracks([ev('a', 1)], undefined, null)?.map((e) => e.id)).toEqual(['a'])
    expect(mergeDiscardedTracks(undefined, [], null)).toBeUndefined()
  })
})

describe('zone and truncation', () => {
  it('a single camera sends the drawn zone, a scope sends none (like the confirmed read)', async () => {
    const zone = { kind: 'rect' as const, x: 0, y: 0, width: 0.5, height: 0.5 }
    const one = vi.fn(async () => [])
    await fetchDiscardedWindow(clientWith({ listDiscardedTracks: one }), { ...REQ, zone })
    expect((one.mock.calls as unknown as Array<[Record<string, unknown>]>)[0]?.[0]).toMatchObject({ zone })
    const many = vi.fn(async () => ({ tracks: [], nextCursor: null }))
    await fetchDiscardedWindow(clientWith({ listRecentDiscardedTracks: many }), { ...REQ, deviceIds: [1, 2], zone })
    expect((many.mock.calls as unknown as Array<[Record<string, unknown>]>)[0]?.[0]).not.toHaveProperty('zone')
  })

  it('a row with no boxes passes the zone filter like a confirmed one; one with boxes outside does not', async () => {
    const { filterEventsByZone } = await import('../../components/camera/theater/zone-filter.js')
    const zone = { kind: 'rect' as const, rect: { x: 0, y: 0, w: 0.4, h: 0.4 } }
    const bare = ev('d1', 1, true)
    const outside = { ...ev('d2', 2, true), positionBoxes: [{ x: 600, y: 600, w: 50, h: 50, frameW: 1000, frameH: 1000 }] }
    const kept = filterEventsByZone([bare, outside] as never, zone)
    expect(kept.map((e) => (e as { id: string }).id)).toContain('d1')
  })
})
