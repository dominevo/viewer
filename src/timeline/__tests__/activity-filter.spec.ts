import { describe, it, expect } from 'vitest'
import { ALL_BAR_KINDS, isFilterAll, type TimelineBarKind } from '../activity-filter.js'

describe('isFilterAll', () => {
  it('is true for empty or fully-selected filters', () => {
    expect(isFilterAll(new Set())).toBe(true)
    expect(isFilterAll(new Set(ALL_BAR_KINDS))).toBe(true)
  })

  it('is false for a partial selection', () => {
    expect(isFilterAll(new Set<TimelineBarKind>(['motion']))).toBe(false)
  })
})
