/**
 * The date pill's ‹ › arrows: the same time of day on the previous / next LOCAL day, and the
 * next arrow refuses a target that would lie in the future (planning#1294).
 */
import { describe, expect, it, vi } from 'vitest'

// The DST cases below are only meaningful in a zone that has them.
vi.hoisted(() => {
  process.env.TZ = 'Europe/Rome'
})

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

  it('next from yesterday clamps to now while the same time today is still ahead', () => {
    // 15:00 yesterday -> 15:00 today is after 14:30 now: land on now, not nowhere.
    const t = dayStepTarget(at(2026, 11, 15, 15, 0), 1, NOW)
    expect(t.targetMs).toBe(NOW)
    expect(t.disabled).toBe(false)
  })

  it('next from yesterday is the same time today once that time of day has passed', () => {
    const t = dayStepTarget(at(2026, 11, 15, 14, 0), 1, NOW)
    expect(t.targetMs).toBe(at(2026, 11, 16, 14, 0))
    expect(t.disabled).toBe(false)
  })

  it('next from a much earlier day never clamps', () => {
    expect(dayStepTarget(at(2026, 11, 3, 23, 59), 1, NOW).targetMs).toBe(at(2026, 11, 4, 23, 59))
  })

  it('live (no playhead) steps from now: previous is yesterday, next is disabled', () => {
    expect(dayStepTarget(null, -1, NOW).targetMs).toBe(at(2026, 11, 15, 14, 30))
    expect(dayStepTarget(null, 1, NOW).disabled).toBe(true)
  })

  it('on today it is disabled whatever the time of day', () => {
    expect(dayStepTarget(at(2026, 11, 16, 0, 5), 1, NOW).disabled).toBe(true)
    expect(dayStepTarget(at(2026, 11, 16, 23, 0), 1, NOW).disabled).toBe(true)
  })

  it('previous is never disabled', () => {
    expect(dayStepTarget(at(2020, 0, 1, 0, 0), -1, NOW).disabled).toBe(false)
  })

  it('steps calendar days across a month boundary, not 24 hours', () => {
    expect(dayStepTarget(at(2026, 11, 1, 8, 0), -1, NOW).targetMs).toBe(at(2026, 10, 30, 8, 0))
  })
})

describe('across a daylight-saving change (Europe/Rome), a ±24 h step would be wrong', () => {
  const HOUR = 3_600_000

  it('the zone under test has the 23 h and 25 h days', () => {
    expect(at(2026, 2, 29, 12) - at(2026, 2, 28, 12)).toBe(23 * HOUR)
    expect(at(2026, 9, 25, 12) - at(2026, 9, 24, 12)).toBe(25 * HOUR)
  })

  it('2026-03-29 (23 h day): previous keeps the wall-clock time, 23 h back', () => {
    const t = dayStepTarget(at(2026, 2, 29, 12), -1, NOW)
    expect(t.targetMs).toBe(at(2026, 2, 28, 12))
    expect(t.targetMs).not.toBe(at(2026, 2, 29, 12) - 24 * HOUR)
  })

  it('2026-03-29 (23 h day): next keeps the wall-clock time, 23 h ahead', () => {
    const t = dayStepTarget(at(2026, 2, 28, 12), 1, NOW)
    expect(t.targetMs).toBe(at(2026, 2, 29, 12))
    expect(t.targetMs).not.toBe(at(2026, 2, 28, 12) + 24 * HOUR)
  })

  it('2026-10-25 (25 h day): previous keeps the wall-clock time, 25 h back', () => {
    const t = dayStepTarget(at(2026, 9, 25, 12), -1, NOW)
    expect(t.targetMs).toBe(at(2026, 9, 24, 12))
    expect(t.targetMs).not.toBe(at(2026, 9, 25, 12) - 24 * HOUR)
  })

  it('2026-10-25 (25 h day): next keeps the wall-clock time, 25 h ahead', () => {
    const t = dayStepTarget(at(2026, 9, 24, 12), 1, NOW)
    expect(t.targetMs).toBe(at(2026, 9, 25, 12))
    expect(t.targetMs).not.toBe(at(2026, 9, 24, 12) + 24 * HOUR)
  })

  it('stepping next then previous over the 25 h day returns to the start', () => {
    const start = at(2026, 9, 24, 8, 45)
    const there = dayStepTarget(start, 1, NOW).targetMs
    expect(dayStepTarget(there, -1, NOW).targetMs).toBe(start)
  })
})
