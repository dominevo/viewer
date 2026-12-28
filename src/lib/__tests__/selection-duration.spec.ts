import { describe, it, expect } from 'vitest'
import { formatSelectionDuration, formatSelectionSpan } from '../selection-duration.js'

describe('formatSelectionDuration', () => {
  it('under an hour is m:ss', () => {
    expect(formatSelectionDuration(0)).toBe('0:00')
    expect(formatSelectionDuration(9_000)).toBe('0:09')
    expect(formatSelectionDuration(605_000)).toBe('10:05')
  })

  it('an hour or more grows an hours field', () => {
    expect(formatSelectionDuration(3_600_000)).toBe('1:00:00')
    expect(formatSelectionDuration(3_725_000)).toBe('1:02:05')
  })

  it('a negative duration never renders as a time', () => {
    expect(formatSelectionDuration(-1)).toBe('0:00')
  })
})

describe('formatSelectionSpan — what the confirm button names', () => {
  it('reads like the operator wrote it', () => {
    expect(formatSelectionSpan(80_000)).toBe('1m20s')
    expect(formatSelectionSpan(45_000)).toBe('45s')
    expect(formatSelectionSpan(60_000)).toBe('1m00s')
    expect(formatSelectionSpan(3_720_000)).toBe('1h02m')
    expect(formatSelectionSpan(0)).toBe('0s')
  })
})
