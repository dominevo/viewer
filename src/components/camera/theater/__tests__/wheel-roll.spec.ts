import { describe, expect, it } from 'vitest'

import { wheelTravelMs, type WheelNotch } from '../timeline-steps.js'
import { NOTCHES_TO_FULL, PAUSE_MS, QUICK_GAP_MS, STILL_WHEEL, TRACKPAD_HOLD_MS, turnWheel, type WheelRoll } from '../wheel-roll.js'

const CLOSEST = 5
const HALF_HOUR = 4
const HOUR = 3
const DOWN: WheelNotch = { notches: 1, px: 100 }
const UP: WheelNotch = { notches: -1, px: -100 }
const FULL_MS = wheelTravelMs(DOWN, CLOSEST)

interface Turn {
  readonly afterMs: number
  readonly notch: WheelNotch | null
}
const turns = (count: number, afterMs: number, notch: WheelNotch | null = DOWN): readonly Turn[] =>
  Array.from({ length: count }, () => ({ afterMs, notch }))

/** The step of every turn. */
function steps(series: readonly Turn[], zoomIndex = CLOSEST): readonly (number | null)[] {
  let roll: WheelRoll = STILL_WHEEL
  let atMs = 1_000
  return series.map(({ afterMs, notch }) => {
    atMs += afterMs
    const step = turnWheel(roll, { atMs, notch, zoomIndex })
    roll = step.roll
    return step.deltaMs
  })
}
const sizes = (series: readonly Turn[], zoomIndex = CLOSEST): readonly number[] => steps(series, zoomIndex).map((step) => Math.abs(step ?? 0))

describe('a wheel turned slowly', () => {
  it('takes the fine step for a notch on its own', () => {
    expect([CLOSEST, HALF_HOUR, HOUR].map((zoom) => steps(turns(1, 0), zoom)[0])).toEqual([-1_000, -5_000, -30_000])
  })
  it('keeps the fine step for a slow series', () => {
    expect(steps(turns(20, QUICK_GAP_MS + 1))).toEqual(Array.from({ length: 20 }, () => -1_000))
  })
})

describe('a wheel rolled quickly', () => {
  it('grows by equal factors to what the browser would have scrolled, at the fifth notch', () => {
    const rolled = sizes(turns(8, 40))
    expect(rolled[0]).toBe(1_000)
    const factors = rolled.slice(1, NOTCHES_TO_FULL + 1).map((size, index) => size / (rolled[index] ?? 0))
    for (const factor of factors) expect(factor).toBeCloseTo((FULL_MS / 1_000) ** (1 / NOTCHES_TO_FULL), 6)
    for (const size of rolled.slice(NOTCHES_TO_FULL)) expect(size).toBeCloseTo(FULL_MS, 3)
  })
  it.each([CLOSEST, HALF_HOUR, HOUR])('crosses an hour in at most one and a half times the notches of the browser, zoom %i', (zoom) => {
    const inBrowser = 3_600_000 / wheelTravelMs(DOWN, zoom)
    let left = 3_600_000
    const needed = sizes(turns(100, 40), zoom).findIndex((size) => (left -= size) <= 0) + 1
    expect(needed / inBrowser).toBeLessThanOrEqual(1.5)
  })
  it('counts the notches of one event as the same roll', () => {
    const sum = sizes(turns(3, 0)).reduce((total, size) => total + size, 0)
    expect(sizes([{ afterMs: 0, notch: { notches: 3, px: 300 } }])[0]).toBeCloseTo(sum, 6)
  })
})

describe('the end of a roll', () => {
  it('is a pause', () => {
    expect(steps([...turns(8, 40), ...turns(1, PAUSE_MS + 1)]).at(-1)).toBe(-1_000)
  })
  it('is a change of direction', () => {
    expect(steps([...turns(8, 40), ...turns(1, 40, UP)]).at(-1)).toBe(1_000)
  })
  it('is reached by slowing down, while a lifted finger only takes a part back', () => {
    const slowing = sizes([...turns(8, 40), ...turns(2, 250)])
    expect(slowing.at(-2)).toBeGreaterThan(1_000)
    expect(slowing.at(-2)).toBeLessThan(FULL_MS)
    expect(slowing.at(-1)).toBe(1_000)
  })
})

describe('a trackpad', () => {
  it('is left to the browser, also when one of its moves looks like a notch', () => {
    expect(steps([...turns(3, 16, null), ...turns(1, 16), ...turns(1, 16, null)])).toEqual([null, null, null, null, null])
  })
  it('gives way to the mouse after a moment', () => {
    expect(steps([...turns(1, 0, null), ...turns(1, TRACKPAD_HOLD_MS + 1)])).toEqual([null, -1_000])
  })
})
