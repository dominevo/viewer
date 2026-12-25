/** The position read when a place is entered or left (planning#1317): precise, bounded, and never made up. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const START = 1_800_000_000_000
const position = (timestamp: number, accuracy = 8) => ({ coords: { latitude: 10, longitude: 20, accuracy, heading: null, speed: null }, timestamp })
const gps = vi.hoisted(() => ({
  asked: [] as unknown[],
  current: (async () => undefined) as () => Promise<unknown>,
  lastKnown: null as unknown,
}))

vi.mock('../../lib/logger.js', () => ({ log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../native.js', () => ({
  loadLocation: () => ({
    Accuracy: { Balanced: 3, High: 4 },
    getForegroundPermissionsAsync: async () => ({ granted: true }),
    getCurrentPositionAsync: async (options: unknown) => {
      gps.asked.push(options)
      return gps.current()
    },
    getLastKnownPositionAsync: async (options: unknown) => {
      gps.asked.push(options)
      return gps.lastKnown
    },
  }),
}))
const { readFix } = await import('../readings.js')

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  gps.asked = []
  gps.lastKnown = null
})
afterEach(() => void vi.useRealTimers())

describe('the fix of a crossing', () => {
  it('asks once for a precise position', async () => {
    gps.current = async () => position(START)
    expect(await readFix(true, { waitMs: 4_000 })).toMatchObject({ timestamp: START, accuracy: 8 })
    expect(gps.asked).toEqual([{ accuracy: 4 }])
  })

  it('waits no longer than it was given, then takes a young last known one with its own time', async () => {
    gps.current = () => new Promise(() => undefined)
    gps.lastKnown = position(START - 60_000, 65)
    const settled = vi.fn()
    void readFix(true, { waitMs: 4_000 }).then(settled)
    await vi.advanceTimersByTimeAsync(3_999)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ timestamp: START - 60_000, accuracy: 65 }))
    expect(gps.asked).toEqual([{ accuracy: 4 }, { maxAge: 120_000 }])
  })

  it('none at all: no position is made up', async () => {
    gps.current = async () => Promise.reject(new Error('no fix'))
    expect(await readFix(true, { waitMs: 4_000 })).toBeNull()
  })

  it('an ordinary foreground reading stays as coarse as before', async () => {
    gps.current = async () => position(START)
    await readFix(true)
    expect(gps.asked).toEqual([{ accuracy: 3 }])
  })
})
