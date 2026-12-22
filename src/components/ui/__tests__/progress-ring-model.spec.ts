import { describe, expect, it } from 'vitest'

import { ringArcLength, ringAccessibilityValue, ringGeometry, ringProgress } from '../progress-ring-model.js'

describe('ring model', () => {
  it('reads null, undefined and a non-number as unknown, never as zero', () => {
    expect(ringProgress(null)).toEqual({ kind: 'unknown' })
    expect(ringProgress(undefined)).toEqual({ kind: 'unknown' })
    expect(ringProgress(Number.NaN)).toEqual({ kind: 'unknown' })
  })

  it('clamps a known value into 0..1', () => {
    expect(ringProgress(0)).toEqual({ kind: 'known', fraction: 0 })
    expect(ringProgress(1.7)).toEqual({ kind: 'known', fraction: 1 })
    expect(ringProgress(-0.2)).toEqual({ kind: 'known', fraction: 0 })
  })

  it('draws the arc as the fraction of the circumference: none at 0, all at 1', () => {
    const { circumference } = ringGeometry(64, 6)
    expect(ringArcLength(ringProgress(0), circumference)).toBe(0)
    expect(ringArcLength(ringProgress(1), circumference)).toBeCloseTo(circumference, 6)
    expect(ringArcLength(ringProgress(0.4), circumference)).toBeCloseTo(circumference * 0.4, 6)
  })

  it('has a radius that keeps the stroke inside the box', () => {
    const g = ringGeometry(64, 6)
    expect(g.radius).toBe(29)
    expect(g.center).toBe(32)
  })

  it('says a percentage when known and no value at all when unknown', () => {
    expect(ringAccessibilityValue(ringProgress(0.4))).toEqual({ min: 0, max: 100, now: 40 })
    expect(ringAccessibilityValue(ringProgress(0))).toEqual({ min: 0, max: 100, now: 0 })
    expect(ringAccessibilityValue(ringProgress(null))).toEqual({ min: 0, max: 100 })
  })
})
