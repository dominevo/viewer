import { describe, it, expect } from 'vitest'
import {
  INITIAL_FEED,
  embedWindowQuery,
  feedAt,
  feedPosition,
  feedPresented,
  feedRate,
  feedSeek,
  feedState,
} from '../overlay-playback'
import { frameFromWindow, readPlaybackWindow, windowStartFor } from '../../../../src/playback-overlay/playback-window-read'

const T = 1_700_000_000_000

describe('the embed playhead (its own clock)', () => {
  it('is null on the live edge: the live feeds draw', () => {
    expect(feedAt(INITIAL_FEED, T)).toBeNull()
    expect(feedAt(feedPosition(INITIAL_FEED, T, 0), 10)).toBeNull()
  })

  it('runs between hub ticks and follows the PRESENTED frame over the send cursor', () => {
    let f = feedState(INITIAL_FEED, 'playing', 0)
    f = feedPosition(f, T, 0)
    expect(feedAt(f, 1_000)).toBe(T + 1_000)
    f = feedPresented(f, T - 800, 1_000)
    expect(feedAt(f, 1_000)).toBe(T - 800)
    // a fresh presented report keeps the (ahead) send cursor out of the clock
    f = feedPosition(f, T + 300, 1_200)
    expect(feedAt(f, 1_200)).toBe(T - 800 + 200)
  })

  it('a seek re-anchors at the target; the rate scales the run; pause freezes', () => {
    let f = feedState(INITIAL_FEED, 'playing', 0)
    f = feedSeek(f, T, 0)
    f = feedRate(f, 4, 0)
    expect(feedAt(f, 500)).toBe(T + 2_000)
    f = feedState(f, 'paused', 500)
    expect(feedAt(f, 9_000)).toBe(T + 2_000)
  })

  it('returning to live forgets the clock', () => {
    const f = feedState(feedSeek(feedState(INITIAL_FEED, 'playing', 0), T, 0), 'live', 5)
    expect(feedAt(f, 6)).toBeNull()
  })
})

describe('the embed reads the shared window and evaluates it at the playhead', () => {
  const row = (first: number, last: number) => ({
    trackId: 't', className: 'person', firstSeen: first, lastSeen: last,
    envelope: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    positions: [{ timestamp: first, x: 0.5, y: 0.5, bbox: { x: 0, y: 0, w: 0.1, h: 0.1 } }],
  })
  const client = (tracks: unknown[]) => ({
    pipelineAnalytics: { listTracks: { query: async () => tracks }, getMotionEvents: { query: async () => [] } },
    deviceHistory: { query: { query: async () => ({ series: [] }) } },
  })

  it('draws occupancy only while the playhead is inside the track', async () => {
    const block = windowStartFor(T)
    const read = await readPlaybackWindow(embedWindowQuery(client([row(T - 2_000, T + 2_000)])), 1, block)
    const at = frameFromWindow(read, T)
    expect(at.availability).toBe('known')
    if (at.availability === 'known') expect(at.occupancy).toEqual([{ className: 'person', count: 1 }])
    const after = frameFromWindow(read, T + 5_000)
    if (after.availability === 'known') expect(after.occupancy).toEqual([])
  })

  it('a hub without a cap answers null; a failing read rethrows only when asked', async () => {
    const q = embedWindowQuery({})
    expect(await q('nope', 'x', {}, { deadlineMs: 50 })).toBeNull()
    const bad = embedWindowQuery({ a: { b: { query: async () => { throw new Error('boom') } } } })
    expect(await bad('a', 'b', {}, { deadlineMs: 50 })).toBeNull()
    await expect(bad('a', 'b', {}, { deadlineMs: 50, rethrow: true })).rejects.toThrow('boom')
  })
})
