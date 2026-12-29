import { describe, it, expect } from 'vitest'
import { decomposeDuration, formatGapLabel } from '../gap-label.js'

describe('formatGapLabel / decomposeDuration', () => {
  it('decomposes whole units', () => {
    expect(decomposeDuration(90_061_000)).toEqual({ days: 1, hours: 1, minutes: 1, seconds: 1 })
  })

  it('reads a negative duration as zero', () => {
    expect(decomposeDuration(-5_000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 })
  })

  it('shows the two most significant non-zero units', () => {
    expect(formatGapLabel(2 * 3_600_000 + 14 * 60_000)).toBe('2h 14m')
    expect(formatGapLabel(45 * 60_000 + 12_000)).toBe('45m 12s')
    expect(formatGapLabel(8_000)).toBe('8s')
    expect(formatGapLabel(3 * 86_400_000 + 5 * 3_600_000 + 9 * 60_000)).toBe('3d 5h')
  })

  it('skips a zero middle unit rather than padding it', () => {
    expect(formatGapLabel(3_600_000 + 5_000)).toBe('1h 5s')
  })

  it('never renders blank', () => {
    expect(formatGapLabel(0)).toBe('0s')
    expect(formatGapLabel(400)).toBe('0s')
  })

  it('takes translated unit suffixes', () => {
    expect(formatGapLabel(7_320_000, { d: 'g', h: 'o', m: 'm', s: 's' })).toBe('2o 2m')
  })
})
