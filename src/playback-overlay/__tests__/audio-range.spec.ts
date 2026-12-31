import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  AUDIO_RANGE_HALF_MS,
  AUDIO_RETRY_MS,
  AUDIO_SELF_RETRIES,
  audioNear,
  createAudioRangeReader,
  levelAt,
  parseAudioSeries,
  type AudioRange,
} from '../audio-range'

const MIN = 60_000
const NOW = 100 * 24 * 60 * MIN
const T0 = NOW - 24 * 60 * MIN

interface Call {
  readonly deviceId: number
  readonly from: number
  readonly to: number
}

/** A hub holding a point every 10 s, except in the holes and after `until`. */
function world(opts: { holes?: readonly (readonly [number, number])[]; until?: () => number } = {}) {
  const calls: Call[] = []
  const state = { fail: false, held: null as AudioRange | null, now: NOW }
  const reader = createAudioRangeReader({
    now: () => state.now,
    onChange: (r) => {
      state.held = r
    },
    read: async (deviceId, from, to) => {
      calls.push({ deviceId, from, to })
      if (state.fail) throw new Error('down')
      const points: { t: number; last: number }[] = []
      const end = Math.min(to, opts.until?.() ?? state.now)
      for (let t = Math.ceil(from / 10_000) * 10_000; t <= end; t += 10_000) {
        if (!opts.holes?.some(([a, b]) => t > a && t < b)) points.push({ t, last: -40 - deviceId })
      }
      return { resolution: 'raw', truncated: false, series: [{ points }] }
    },
  })
  const want = async (deviceId: number, t: number): Promise<number | null> => {
    reader.want(deviceId, t)
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    return levelAt(state.held, deviceId, t)
  }
  return { calls, state, reader, want }
}

describe('audioNear', () => {
  const series = parseAudioSeries({ resolution: 'raw', series: [{ points: [{ t: 100_000, last: -50 }, { t: 200_000, last: -30 }] }] })
  it('takes the nearest point on either side, at most 60 s away for raw', () => {
    expect(audioNear(series, 60_000)).toBe(-50)
    expect(audioNear(series, 149_000)).toBe(-50)
    expect(audioNear(series, 151_000)).toBe(-30)
    expect(audioNear(series, 260_000)).toBe(-30)
    expect(audioNear(series, 39_000)).toBeNull()
    expect(audioNear(series, 261_000)).toBeNull()
    expect(audioNear(null, 0)).toBeNull()
  })
  it('reaches a bucket width for rollups', () => {
    const rolled = parseAudioSeries({ resolution: '5m', series: [{ points: [{ t: 0, last: -42 }] }] })
    expect(audioNear(rolled, 300_000)).toBe(-42)
    expect(audioNear(rolled, 301_000)).toBeNull()
  })
})

describe('the held audio range', () => {
  it('a 20 minute scrub in one-minute jumps never answers null and makes one read', async () => {
    const w = world()
    for (let m = 0; m <= 20; m += 1) expect(await w.want(1, T0 + m * MIN), `minute ${m}`).toBe(-41)
    expect(w.calls).toEqual([{ deviceId: 1, from: T0 - AUDIO_RANGE_HALF_MS, to: T0 + AUDIO_RANGE_HALF_MS }])
  })

  it('reads the next range before the edge', async () => {
    const w = world()
    await w.want(1, T0)
    expect(await w.want(1, T0 + 26 * MIN)).toBe(-41)
    expect(w.calls).toHaveLength(2)
    expect(await w.want(1, T0 + 40 * MIN)).toBe(-41)
    expect(w.calls).toHaveLength(2)
  })

  it('a five minute hole answers null in its middle, with no further read', async () => {
    const w = world({ holes: [[T0 + 5 * MIN, T0 + 10 * MIN]] })
    expect(await w.want(1, T0)).toBe(-41)
    expect(await w.want(1, T0 + 7.5 * MIN)).toBeNull()
    expect(w.calls).toHaveLength(1)
  })

  it('reads again when the playhead comes near the last point of a range that reaches past now', async () => {
    const w = world()
    const start = NOW - 2 * MIN
    await w.want(1, start)
    w.state.now = NOW + MIN
    expect(await w.want(1, NOW - 20_000)).toBe(-41)
    expect(w.calls).toHaveLength(2)
    // not again on the next tick
    await w.want(1, NOW - 10_000)
    expect(w.calls).toHaveLength(2)
  })

  it('a failed read keeps the old range while it serves, else answers null, never 0', async () => {
    const w = world()
    await w.want(1, T0)
    w.state.fail = true
    expect(await w.want(1, T0 + 26 * MIN)).toBe(-41)
    expect(await w.want(1, T0 + 120 * MIN)).toBeNull()
  })

  it('another camera forgets the held range', async () => {
    const w = world()
    await w.want(1, T0)
    w.reader.want(2, T0)
    expect(w.state.held).toBeNull()
    expect(await w.want(2, T0)).toBe(-42)
  })

  it('has one read in flight and reads the newest wanted place next', async () => {
    const calls: number[] = []
    const gates: (() => void)[] = []
    const reader = createAudioRangeReader({
      now: () => NOW,
      onChange: () => {},
      read: (_d, from) => {
        calls.push(from + AUDIO_RANGE_HALF_MS)
        return new Promise((resolve) => gates.push(() => resolve({ series: [] })))
      },
    })
    reader.want(1, T0)
    reader.want(1, T0 - 120 * MIN)
    reader.want(1, T0 - 240 * MIN)
    expect(calls).toEqual([T0])
    gates[0]?.()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toEqual([T0, T0 - 240 * MIN])
  })

  it('a cut answer claims only what it holds', async () => {
    let held: AudioRange | null = null
    const reader = createAudioRangeReader({
      now: () => NOW,
      onChange: (r) => {
        held = r
      },
      read: async () => ({ truncated: true, series: [{ points: [{ t: T0 + 10 * MIN, last: -30 }] }] }),
    })
    reader.want(1, T0)
    await new Promise((r) => setTimeout(r, 0))
    expect(held).toMatchObject({ from: T0 + 10 * MIN })
  })
})

describe('a failed read where the playhead stands still (planning#1767)', () => {
  afterEach(() => vi.useRealTimers())

  function failing(failures: number) {
    vi.useFakeTimers({ now: NOW })
    const calls: number[] = []
    let held: AudioRange | null = null
    const reader = createAudioRangeReader({
      now: () => Date.now(),
      onChange: (r) => {
        held = r
      },
      read: async (deviceId) => {
        calls.push(deviceId)
        if (calls.length <= failures) throw new Error('down')
        return { series: [{ points: [{ t: T0, last: -33 }] }] }
      },
    })
    const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
    return { calls, reader, pass, level: () => levelAt(held, 1, T0) }
  }

  it('is asked again by itself', async () => {
    const w = failing(1)
    w.reader.want(1, T0)
    await w.pass(AUDIO_RETRY_MS)
    expect(w.calls).toHaveLength(2)
    expect(w.level()).toBe(-33)
  })

  it('stops after its bound on a hub that keeps failing', async () => {
    const w = failing(Infinity)
    w.reader.want(1, T0)
    await w.pass(AUDIO_RETRY_MS * 20)
    expect(w.calls).toHaveLength(1 + AUDIO_SELF_RETRIES)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('leaves no timer once nothing is wanted', async () => {
    const w = failing(Infinity)
    w.reader.want(1, T0)
    await w.pass(0)
    expect(vi.getTimerCount()).toBe(1)
    w.reader.reset()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('another camera drops the old one’s retry, and a late failure of it holds nothing back', async () => {
    const w = failing(1)
    w.reader.want(1, T0)
    w.reader.want(2, T0)
    await w.pass(0)
    expect(w.calls).toEqual([1, 2])
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('a late answer for the same camera', () => {
  it('does not replace the range that still serves the wanted moment', async () => {
    let held: AudioRange | null = null
    const gates: (() => void)[] = []
    const calls: number[] = []
    const reader = createAudioRangeReader({
      now: () => NOW,
      onChange: (r) => {
        held = r
      },
      read: (_d, from) => {
        const centre = from + AUDIO_RANGE_HALF_MS
        calls.push(centre)
        return new Promise((resolve) => gates.push(() => resolve({ series: [{ points: [{ t: centre, last: -33 }] }] })))
      },
    })
    const answer = async (i: number) => {
      gates[i]?.()
      await new Promise((r) => setTimeout(r, 0))
    }
    reader.want(1, T0)
    await answer(0)
    reader.want(1, T0 - 240 * MIN)
    reader.want(1, T0)
    await answer(1)
    expect(levelAt(held, 1, T0)).toBe(-33)
    expect(calls).toEqual([T0, T0 - 240 * MIN])
  })
})
