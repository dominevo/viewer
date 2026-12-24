import { describe, expect, it } from 'vitest'
import { isCurrent, MAX_FIX_AGE_MS, toPersonalFix, type RawFix } from '../fix.js'

const NOW = 1_800_000_000_000
const raw: RawFix = { latitude: 10, longitude: 20, accuracy: 12, heading: 90, speed: 1.5, timestamp: NOW - 5_000 }

describe('a position from the OS', () => {
  it('keeps its own time and readings', () => {
    expect(toPersonalFix(raw, NOW)).toEqual({ latitude: 10, longitude: 20, accuracy: 12, heading: 90, speed: 1.5, fixAt: NOW - 5_000 })
  })
  it('is refused when it is not one: (0,0), out of range, NaN, mocked, from the future', () => {
    for (const bad of [
      { ...raw, latitude: 0, longitude: 0 },
      { ...raw, latitude: 91 },
      { ...raw, longitude: Number.NaN },
      { ...raw, mocked: true },
      { ...raw, timestamp: NOW + 61_000 },
    ]) expect(toPersonalFix(bad, NOW)).toBeNull()
  })
  it('leaves out negative heading, speed and accuracy instead of zeroing them', () => {
    expect(toPersonalFix({ ...raw, heading: -1, speed: -1, accuracy: -1 }, NOW)).toEqual({ latitude: 10, longitude: 20, fixAt: NOW - 5_000 })
  })
  it('of any age is a position; only a young one is where the phone is now', () => {
    const old = toPersonalFix({ ...raw, timestamp: NOW - MAX_FIX_AGE_MS - 1 }, NOW)
    expect(old).not.toBeNull()
    expect(old !== null && isCurrent(old, NOW)).toBe(false)
  })
})
