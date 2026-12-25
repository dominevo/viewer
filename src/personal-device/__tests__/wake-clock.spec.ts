/** The seconds of a wake count from when the OS woke the app, not from when its code was ready (planning#1317). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const START = 1_800_000_000_000
type Run = (body: { data?: unknown; error: null }) => Promise<void>
const seen = vi.hoisted(() => ({
  region: null as unknown,
  position: null as unknown,
  onFix: null as unknown,
  queued: [] as unknown[],
  startedAt: [] as unknown[],
  /** Loading the report code takes this long. */
  loads: 0,
}))
vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../runtime.js', async () => {
  await new Promise((resolve) => setTimeout(resolve, seen.loads))
  return {
    handleRegionEvent: async (_crossing: unknown, _place: unknown, startedAt: unknown) => void seen.startedAt.push(startedAt),
    handleBackgroundFix: async (_fix: unknown, startedAt: unknown) => void seen.startedAt.push(startedAt),
    keepFixes: async () => true,
    sendTrail: async (startedAt: unknown) => void seen.startedAt.push(startedAt),
  }
})
vi.mock('../native.js', () => ({
  loadTaskManager: () => ({ defineTask: (_name: string, run: unknown) => void (seen.region = run) }),
  loadLocationNext: () => ({ defineLocationTask: (task: { onPosition: unknown }) => void (seen.position = task.onPosition) }),
  loadSignificantLocation: () => ({
    addListener: (_event: string, listener: unknown) => void (seen.onFix = listener),
    peekFixes: async () => seen.queued,
    discardFixes: async () => undefined,
    drainFixes: async () => seen.queued,
  }),
}))

const fix = { latitude: 10, longitude: 20, accuracy: 5, timestamp: START }
const wakes: Record<string, () => void> = {
  'a crossed place': () => void (seen.region as Run)({ data: { eventType: 1, region: { identifier: 'p1' } }, error: null }),
  'a position': () => (seen.position as (position: unknown) => void)({ coordinates: fix, timestamp: START }),
  'a significant change': () => (seen.onFix as (value: unknown) => void)(fix),
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  vi.resetModules()
  seen.queued = []
  seen.startedAt = []
  seen.loads = 0
})
afterEach(() => void vi.useRealTimers())

describe('when the seconds of a wake begin', () => {
  it.each(Object.keys(wakes))('%s: when it arrived, not when the code was loaded', async (name) => {
    await import('../task.js')
    vi.setSystemTime(START + 60_000)
    seen.loads = 700
    wakes[name]?.()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(seen.startedAt).toEqual([START + 60_000])
  })

  it.each(Object.keys(wakes))('%s that started the process: the start itself counts too', async (name) => {
    await import('../task.js')
    await vi.advanceTimersByTimeAsync(300)
    wakes[name]?.()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(seen.startedAt).toEqual([START - 1_500])
  })

  it('positions queued before the code ran', async () => {
    seen.queued = [fix]
    await import('../task.js')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(seen.startedAt).toEqual([START - 1_500])
  })
})
