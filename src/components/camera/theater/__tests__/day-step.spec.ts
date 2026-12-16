/**
 * The date pill's ‹ › arrows: the same time of day on the previous / next LOCAL day, and the
 * next arrow refuses a target that would lie in the future (planning#1294).
 */
import { describe, expect, it } from 'vitest'

import { dayStepTarget } from '../day-step.js'

const at = (y: number, m: number, d: number, h: number, min = 0): number =>
  new Date(y, m, d, h, min).getTime()

const NOW = at(2026, 11, 16, 14, 30)

describe('dayStepTarget', () => {
  it('previous is the same wall-clock time yesterday', () => {
    const t = dayStepTarget(at(2026, 11, 10, 9, 15), -1, NOW)
    expect(t.targetMs).toBe(at(2026, 11, 9, 9, 15))
    expect(t.disabled).toBe(false)
  })

  it('next is the same wall-clock time tomorrow when that is not in the future', () => {
    const t = dayStepTarget(at(2026, 11, 10, 9, 15), 1, NOW)
    expect(t.targetMs).toBe(at(2026, 11, 11, 9, 15))
    expect(t.disabled).toBe(false)
  })

  it('next is disabled when the playhead is on today', () => {
    expect(dayStepTarget(at(2026, 11, 16, 9, 0), 1, NOW).disabled).toBe(true)
  })

  it('next from yesterday is disabled while the same time today is still ahead', () => {
    // 15:00 yesterday -> 15:00 today is after 14:30 now.
    expect(dayStepTarget(at(2026, 11, 15, 15, 0), 1, NOW).disabled).toBe(true)
  })

  it('next from yesterday is allowed once that time of day has passed', () => {
    expect(dayStepTarget(at(2026, 11, 15, 14, 0), 1, NOW).disabled).toBe(false)
  })

  it('live (no playhead) steps from now: previous is yesterday, next is disabled', () => {
    expect(dayStepTarget(null, -1, NOW).targetMs).toBe(at(2026, 11, 15, 14, 30))
    expect(dayStepTarget(null, 1, NOW).disabled).toBe(true)
  })

  it('previous is never disabled', () => {
    expect(dayStepTarget(at(2020, 0, 1, 0, 0), -1, NOW).disabled).toBe(false)
  })

  it('steps calendar days across a month boundary, not 24 hours', () => {
    expect(dayStepTarget(at(2026, 11, 1, 8, 0), -1, NOW).targetMs).toBe(at(2026, 10, 30, 8, 0))
  })
})
