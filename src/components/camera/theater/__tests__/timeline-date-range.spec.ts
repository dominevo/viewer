import { describe, expect, it } from 'vitest'

import { MONTHS_CHUNK, monthsBackCovering, olderChunkEmpty, rangeStartMs } from '../timeline-date-range.js'

const NOW = new Date(2026, 11, 8, 14, 32).getTime()
const day = (y: number, m: number, d: number): number => new Date(y, m, d).getTime()

describe('rangeStartMs', () => {
  it('is the first of the month `monthsBack` months back', () => {
    expect(rangeStartMs(NOW, 12)).toBe(day(2025, 11, 1))
    expect(rangeStartMs(NOW, 24)).toBe(day(2024, 11, 1))
  })
})

describe('monthsBackCovering', () => {
  it.each([
    ['today', day(2026, 11, 8), MONTHS_CHUNK],
    ['exactly 12 months back', day(2025, 11, 20), MONTHS_CHUNK],
    ['13 months back needs the second year', day(2025, 10, 20), 24],
    ['24 months back', day(2024, 11, 3), 24],
    ['25 months back needs the third year', day(2024, 10, 3), 36],
  ])('%s', (_name, dayMs, expected) => {
    expect(monthsBackCovering(NOW, dayMs)).toBe(expected)
  })
})

describe('olderChunkEmpty', () => {
  it('the first year is never "empty": there is nothing before it to stop at', () => {
    expect(olderChunkEmpty(new Set(), NOW, 12)).toBe(false)
  })
  it('a second year with a day older than the first is not empty', () => {
    expect(olderChunkEmpty(new Set([day(2026, 5, 1), day(2025, 3, 1)]), NOW, 24)).toBe(false)
  })
  it('a second year holding only the first year is empty: the hub has nothing older', () => {
    expect(olderChunkEmpty(new Set([day(2026, 5, 1)]), NOW, 24)).toBe(true)
  })
})
