import { describe, expect, it } from 'vitest'

import { keyStepMs, readWheelNotch, timelineStepTarget, wheelStepMs } from '../timeline-steps.js'

const key = (name: string, shiftKey = false, ctrlKey = false) => ({ key: name, shiftKey, ctrlKey, altKey: false, metaKey: false })

describe('a mouse wheel is told from a trackpad', () => {
  it.each([
    ['Chrome on Windows', { deltaMode: 0, deltaY: 100, wheelDeltaY: -120 }, { notches: 1, px: 100 }],
    ['Chrome on Linux', { deltaMode: 0, deltaY: -120, wheelDeltaY: 120 }, { notches: -1, px: -120 }],
    ['two notches in one event', { deltaMode: 0, deltaY: 200, wheelDeltaY: -240 }, { notches: 2, px: 200 }],
    ['Firefox', { deltaMode: 1, deltaY: 3, wheelDeltaY: null }, { notches: 1, px: 100 }],
    ['Firefox, one line', { deltaMode: 1, deltaY: -1, wheelDeltaY: null }, { notches: -1, px: -100 }],
    ['Chrome on macOS', { deltaMode: 0, deltaY: 4.000244140625, wheelDeltaY: -12 }, { notches: 1, px: 4.000244140625 }],
  ])('%s', (_name, reading, notch) => {
    expect(readWheelNotch(reading)).toEqual(notch)
  })

  it.each([
    ['a small move', { deltaMode: 0, deltaY: 3, wheelDeltaY: -9 }],
    ['forty pixels on macOS, which make 120 units', { deltaMode: 0, deltaY: 40, wheelDeltaY: -120 }],
    ['a sideways move', { deltaMode: 0, deltaY: 0, wheelDeltaY: 0 }],
    ['a Firefox trackpad', { deltaMode: 0, deltaY: 12, wheelDeltaY: null }],
    ['a wheel without notches', { deltaMode: 0, deltaY: 12.5, wheelDeltaY: -15 }],
  ])('leaves %s to the browser', (_name, reading) => {
    expect(readWheelNotch(reading)).toBeNull()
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
