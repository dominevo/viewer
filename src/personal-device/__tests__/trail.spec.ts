import { describe, expect, it } from 'vitest'
import type { PersonalFix } from '../fix.js'
import {
  addFixes,
  batchAccepted,
  batchRefused,
  boundTrail,
  EMPTY_TRAIL,
  nextBatch,
  parseTrail,
  REPORT_MAX_FIXES,
  TRAIL_MAX_AGE_MS,
  TRAIL_MAX_FIXES,
  trailOf,
  type Trail,
} from '../trail.js'

const NOW = 1_800_000_000_000
const at = (fixAt: number): PersonalFix => ({ latitude: 10, longitude: 20, fixAt })
const times = (fixes: readonly PersonalFix[]): number[] => fixes.map((fix) => fix.fixAt)
const own = trailOf(EMPTY_TRAIL, 7)
const many = (count: number): Trail => addFixes(own, Array.from({ length: count }, (_, i) => at(NOW - count + i)))

describe('the trail', () => {
  it('is ordered by the time of the fix, not by arrival, and holds each fix once', () => {
    const trail = addFixes(addFixes(own, [at(5), at(9)]), [at(3), at(9), at(3)])
    expect(times(trail.fixes)).toEqual([3, 5, 9])
    expect(addFixes(trail, [at(5)])).toBe(trail)
  })

  it('keeps the newest 2,000 and nothing older than 7 days', () => {
    const over = many(TRAIL_MAX_FIXES + 3)
    expect(times(boundTrail(over, NOW).fixes)).toEqual(times(over.fixes).slice(3))
    const old = addFixes(own, [at(NOW - TRAIL_MAX_AGE_MS - 1), at(NOW - TRAIL_MAX_AGE_MS)])
    expect(times(boundTrail(old, NOW).fixes)).toEqual([NOW - TRAIL_MAX_AGE_MS])
    expect(boundTrail(own, NOW)).toBe(own)
  })

  it('cuts reports of at most 500 from the old end', () => {
    const trail = many(REPORT_MAX_FIXES + 10)
    const batch = nextBatch(trail)
    expect(batch.alone).toBe(false)
    expect(times(batch.fixes)).toEqual(times(trail.fixes).slice(0, REPORT_MAX_FIXES))
  })

  it('an accepted batch takes exactly its own fixes: one that arrived meanwhile, even older, stays', () => {
    const trail = addFixes(own, [at(4), at(6)])
    const batch = nextBatch(trail)
    expect(times(batchAccepted(addFixes(trail, [at(5), at(8)]), batch).fixes)).toEqual([5, 8])
  })

  it('finds the one malformed fix, deletes only that one, and needs few reports', () => {
    const bad = NOW - 123
    let trail = many(REPORT_MAX_FIXES)
    const accepted: number[] = []
    let reports = 0
    while (trail.fixes.length > 0 && reports < 100) {
      reports += 1
      const batch = nextBatch(trail)
      if (batch.fixes.some((fix) => fix.fixAt === bad)) trail = batchRefused(trail, batch)
      else {
        accepted.push(...times(batch.fixes))
        trail = batchAccepted(trail, batch)
      }
    }
    expect(accepted).toHaveLength(REPORT_MAX_FIXES - 1)
    expect(accepted).not.toContain(bad)
    expect(accepted).toEqual([...accepted].sort((a, b) => a - b))
    expect(reports).toBeLessThan(25)
  })

  it('a single fix refused together with the other readings is not blamed yet: it goes alone first', () => {
    const one = addFixes(own, [at(1)])
    const refused = batchRefused(one, nextBatch(one))
    expect(times(refused.fixes)).toEqual([1])
    expect(nextBatch(refused)).toEqual({ fixes: [at(1)], alone: true })
    expect(batchRefused(refused, nextBatch(refused)).fixes).toEqual([])
  })

  it('belongs to one registration', () => {
    expect(trailOf(addFixes(own, [at(1)]), 8)).toEqual({ deviceId: 8, fixes: [], limit: null, upload: null })
  })

  it('reads back what it wrote, and drops what is not a fix', () => {
    const trail: Trail = { deviceId: 7, fixes: [{ ...at(1), accuracy: 5 }, at(2)], limit: 4, upload: { state: 'outstanding', uploadId: 'u1', keys: ['1/10/20'] } }
    expect(parseTrail(JSON.parse(JSON.stringify(trail)))).toEqual(trail)
    expect(parseTrail({ deviceId: 7, fixes: [at(1), null, { latitude: 95, longitude: 1, fixAt: 2 }], limit: 0 })).toEqual({ deviceId: 7, fixes: [at(1)], limit: null, upload: null })
    expect(parseTrail('x')).toEqual(EMPTY_TRAIL)
  })
})
