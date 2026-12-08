import { describe, expect, it } from 'vitest'
import {
  buildDayStrip,
  reachedStripEnd,
  buildHourItems,
  buildMonthStrip,
  clampMinutes,
  commitSummary,
  resolveCommitEpoch,
} from '../date-time-picker-model.js'

// Tuesday 2026-12-08 14:32 local.
const NOW = new Date(2026, 11, 8, 14, 32).getTime()
const day = (y: number, m: number, d: number): number => new Date(y, m, d).getTime()
const IT = { today: 'Oggi', yesterday: 'Ieri' }

describe('buildMonthStrip', () => {
  it('lists the current month then 12 back, newest first, with the year only when it differs', () => {
    const items = buildMonthStrip({ nowMs: NOW, locale: 'it', footageDays: null })
    expect(items).toHaveLength(13)
    expect(items[0]?.label).toBe('dic')
    expect(items[0]?.monthStartMs).toBe(day(2026, 11, 1))
    expect(items[1]?.label).toBe('nov')
    // January 2026 is the same year; December 2025 is not.
    expect(items[11]?.label).toBe('gen')
    expect(items[12]?.label).toBe('dic 25')
  })

  it('dims a month only when the footage answer says it has none; unanswered dims nothing', () => {
    const footage = new Set([day(2026, 11, 7), day(2026, 9, 3)])
    const dimmed = buildMonthStrip({ nowMs: NOW, locale: 'it', footageDays: footage })
    expect(dimmed.filter((m) => !m.disabled).map((m) => m.label)).toEqual(['dic', 'ott'])
    const unanswered = buildMonthStrip({ nowMs: NOW, locale: 'it', footageDays: null })
    expect(unanswered.some((m) => m.disabled)).toBe(false)
  })

  it('reaches back to a picked day older than the window', () => {
    const items = buildMonthStrip({ nowMs: NOW, locale: 'it', footageDays: null, includeMs: day(2024, 5, 10) })
    expect(items.at(-1)?.monthStartMs).toBe(day(2024, 5, 1))
  })
})

describe('buildDayStrip', () => {
  it('the current month starts at today and runs newest first (no future day)', () => {
    const days = buildDayStrip({ monthStartMs: day(2026, 11, 1), nowMs: NOW, locale: 'it', footageDays: null, labels: IT })
    expect(days[0]?.dayOfMonth).toBe(8)
    expect(days[0]?.caption).toBe('Oggi')
    expect(days[1]?.caption).toBe('Ieri')
    expect(days.at(-1)?.dayOfMonth).toBe(1)
    expect(days).toHaveLength(8)
  })

  it('a past month runs from its last day, with a weekday caption beyond a week', () => {
    const days = buildDayStrip({ monthStartMs: day(2026, 10, 1), nowMs: NOW, locale: 'it', footageDays: null, labels: IT })
    expect(days).toHaveLength(30)
    expect(days[0]?.dayOfMonth).toBe(30)
    expect(days[0]?.caption).toBe('lun')
  })

  it('a dot only where the footage set names the day', () => {
    const footage = new Set([day(2026, 11, 7)])
    const days = buildDayStrip({ monthStartMs: day(2026, 11, 1), nowMs: NOW, locale: 'it', footageDays: footage, labels: IT })
    expect(days.filter((d) => d.hasFootage).map((d) => d.dayOfMonth)).toEqual([7])
    const none = buildDayStrip({ monthStartMs: day(2026, 11, 1), nowMs: NOW, locale: 'it', footageDays: null, labels: IT })
    expect(none.some((d) => d.hasFootage)).toBe(false)
  })
})

describe('hours and minutes — the future is not selectable', () => {
  it('today: hours after the current one are disabled, the current one is not', () => {
    const hours = buildHourItems(day(2026, 11, 8), NOW, null)
    expect(hours).toHaveLength(24)
    expect(hours[14]?.disabled).toBe(false)
    expect(hours[15]?.disabled).toBe(true)
    expect(hours[23]?.disabled).toBe(true)
  })

  it('a past day has no disabled hour', () => {
    expect(buildHourItems(day(2026, 11, 7), NOW, null).some((h) => h.disabled)).toBe(false)
  })

  it('the histogram is the fraction of each hour covered by footage', () => {
    const start = new Date(2026, 11, 7, 7, 0).getTime()
    const hours = buildHourItems(day(2026, 11, 7), NOW, [{ startMs: start + 15 * 60_000, endMs: start + 45 * 60_000 }])
    expect(hours[7]?.footage).toBeCloseTo(0.5)
    expect(hours[8]?.footage).toBe(0)
  })

  it('minutes clamp to now today and to 23:59 on a past day; never below 00:00', () => {
    expect(clampMinutes(20 * 60, day(2026, 11, 8), NOW)).toBe(14 * 60 + 32)
    expect(clampMinutes(20 * 60, day(2026, 11, 7), NOW)).toBe(20 * 60)
    expect(clampMinutes(24 * 60 + 40, day(2026, 11, 7), NOW)).toBe(24 * 60 - 1)
    expect(clampMinutes(-5, day(2026, 11, 7), NOW)).toBe(0)
  })
})

describe('the commit', () => {
  const reference = new Date(2026, 11, 8, 7, 15).getTime()
  const base = { nowMs: NOW, referenceMs: reference, locale: 'it', labels: IT }

  it('"same time" keeps the playhead time of day; today clamps to now', () => {
    expect(resolveCommitEpoch({ dayMs: day(2026, 11, 7), nowMs: NOW, referenceMs: reference, time: { kind: 'same' } })).toBe(
      new Date(2026, 11, 7, 7, 15).getTime(),
    )
    const late = new Date(2026, 11, 7, 23, 0).getTime()
    expect(resolveCommitEpoch({ dayMs: day(2026, 11, 8), nowMs: NOW, referenceMs: late, time: { kind: 'same' } })).toBe(NOW)
  })

  it('a chosen time is never in the future', () => {
    expect(
      resolveCommitEpoch({ dayMs: day(2026, 11, 8), nowMs: NOW, referenceMs: reference, time: { kind: 'custom', minutes: 23 * 60 } }),
    ).toBe(new Date(2026, 11, 8, 14, 32).getTime())
  })

  it('the button names where it goes', () => {
    expect(commitSummary({ ...base, mode: 'datetime', dayMs: day(2026, 11, 7), time: { kind: 'same' } })).toBe('Ieri 07:15')
    expect(commitSummary({ ...base, mode: 'datetime', dayMs: day(2026, 11, 7), time: { kind: 'custom', minutes: 9 * 60 + 5 } })).toBe(
      'Ieri 09:05',
    )
    expect(commitSummary({ ...base, mode: 'date', dayMs: day(2026, 11, 7), time: { kind: 'same' } })).toBe('Ieri')
  })
})

describe('reachedStripEnd', () => {
  it('is true within a thumb of the far end, false before it', () => {
    expect(reachedStripEnd(1000, 100, 1100)).toBe(true)
    expect(reachedStripEnd(960, 100, 1100)).toBe(true)
    expect(reachedStripEnd(500, 100, 1100)).toBe(false)
  })
  it('is false for a strip that has not been measured yet', () => {
    expect(reachedStripEnd(0, 0, 0)).toBe(false)
  })
})
