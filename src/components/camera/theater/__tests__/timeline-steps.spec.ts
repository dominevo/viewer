import { describe, expect, it } from 'vitest'

import { keyStepMs, readWheelNotch, timelineStepTarget, wheelStepMs, type WheelReading } from '../timeline-steps.js'

const key = (name: string, shiftKey = false, ctrlKey = false) => ({ key: name, shiftKey, ctrlKey, altKey: false, metaKey: false })

const reading = (deltaY: number, wheelDeltaY: number | null, more: Partial<WheelReading> = {}): WheelReading => ({
  deltaMode: 0, deltaY, wheelDeltaY, pageZoom: 1, pixelRatio: 1, ...more,
})
const MAC_TICK_PX = 4.000244140625

describe('a mouse wheel is told from a trackpad', () => {
  it.each([
    ['Chrome on Windows', reading(100, -120), { notches: 1, px: 100 }],
    ['Chrome on Linux', reading(-120, 120), { notches: -1, px: -120 }],
    ['two notches in one event', reading(200, -240), { notches: 2, px: 200 }],
    ['Firefox', reading(3, -120, { deltaMode: 1 }), { notches: 1, px: 100 }],
    ['Firefox, one line', reading(-1, null, { deltaMode: 1 }), { notches: -1, px: -100 }],
    ['macOS', reading(MAC_TICK_PX, -12), { notches: 1, px: MAC_TICK_PX }],
    ['macOS, page at 110% on a double screen', reading((MAC_TICK_PX * 6) / 1.1, -65, { pageZoom: 1.1, pixelRatio: 2.2 }), { notches: 1, px: (MAC_TICK_PX * 6) / 1.1 }],
  ])('%s', (_name, event, notch) => {
    expect(readWheelNotch(event)).toEqual(notch)
  })

  // Read in Chrome: the page's zoom divides the units and cuts the fraction off.
  it.each([
    [596 / 542, -109],
    [500 / 200, -48],
    [500 / 555, -133],
    [756 / 1128, -179],
  ])('with the page at %f', (pageZoom, units) => {
    expect(readWheelNotch(reading(100, units, { pageZoom, pixelRatio: pageZoom }))).toEqual({ notches: 1, px: 100 })
  })

  it.each([
    ['a small move', reading(3, -9)],
    ['forty pixels on macOS, which make 120 units', reading(40, -120)],
    ['the same on a zoomed page', reading(40 / 1.1, -109, { pageZoom: 1.1, pixelRatio: 2.2 })],
    ['four whole pixels, next to a tick', reading(4, -12, { pixelRatio: 2 })],
    ['a sideways move', reading(0, 0)],
    ['pixels without units', reading(12, null)],
    ['a wheel without notches', reading(12.5, -15)],
  ])('leaves %s to the browser', (_name, event) => {
    expect(readWheelNotch(event)).toBeNull()
  })
})

describe('a notch follows the zoom', () => {
  const notch = { notches: 1, px: 100 }
  it('is a second at the closest zoom and what the browser scrolls at the widest', () => {
    expect(wheelStepMs(notch, 5)).toBe(-1_000)
    expect(Math.round(wheelStepMs(notch, 0) / 1_000)).toBe(-5_294)
  })
  it('grows with every wider zoom', () => {
    const steps = [5, 4, 3, 2, 1, 0].map((zoom) => Math.abs(wheelStepMs(notch, zoom)))
    expect([...steps].sort((a, b) => a - b)).toEqual(steps)
    expect(new Set(steps).size).toBe(6)
  })
  it('never moves more than the browser would have', () => {
    expect(Math.abs(wheelStepMs({ notches: 1, px: 4 }, 1))).toBeLessThan(900_000 / 5)
  })
  it('goes forward when the wheel turns up', () => {
    expect(wheelStepMs({ notches: -2, px: -200 }, 5)).toBe(2_000)
  })
})

describe('the arrow keys', () => {
  it('move one second, ten with Shift; up is forward because the newest is at the top', () => {
    expect([key('ArrowLeft'), key('ArrowDown'), key('ArrowRight'), key('ArrowUp')].map(keyStepMs)).toEqual([-1_000, -1_000, 1_000, 1_000])
    expect(keyStepMs(key('ArrowLeft', true))).toBe(-10_000)
  })
  it('leave every other key, and the browser shortcuts, alone', () => {
    expect(keyStepMs(key('PageDown'))).toBeNull()
    expect(keyStepMs(key('ArrowLeft', false, true))).toBeNull()
  })
})

describe('where a step lands', () => {
  const at = { topMs: 1_000_000, oldestMs: 100_000, liveToleranceMs: 15_000 }
  it('is the exact time asked', () => {
    expect(timelineStepTarget({ ...at, fromMs: 500_000, deltaMs: -1_000 })).toEqual({ kind: 'epoch', epochMs: 499_000 })
  })
  it('leaves live with one step back', () => {
    expect(timelineStepTarget({ ...at, fromMs: at.topMs, deltaMs: -1_000 })).toEqual({ kind: 'epoch', epochMs: 984_000 })
  })
  it('goes live with a step into the last seconds', () => {
    expect(timelineStepTarget({ ...at, fromMs: 984_500, deltaMs: 1_000 })).toEqual({ kind: 'live' })
  })
  it('stops at the oldest end', () => {
    expect(timelineStepTarget({ ...at, fromMs: 100_500, deltaMs: -10_000 })).toEqual({ kind: 'epoch', epochMs: 100_000 })
  })
})
