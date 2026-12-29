import { describe, it, expect } from 'vitest'
import { availabilityToCoverage } from '../availability-coverage.js'

describe('availabilityToCoverage', () => {
  it('merges per-profile ranges into one sorted non-overlapping coverage', () => {
    const ranges = [
      { profile: 'high', startMs: 0, endMs: 100 },
      { profile: 'low', startMs: 90, endMs: 200 }, // overlaps high → merge
      { profile: 'low', startMs: 300, endMs: 400 }, // disjoint
    ]
    expect(availabilityToCoverage(ranges)).toEqual([
      { startMs: 0, endMs: 200 },
      { startMs: 300, endMs: 400 },
    ])
  })

  it('returns [] for empty input', () => {
    expect(availabilityToCoverage([])).toEqual([])
  })
})
