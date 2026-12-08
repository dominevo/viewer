/**
 * friendly-date — the ONE caption rule. Fixtures are LOCAL dates; NOW is a
 * Tuesday 2026-12-08 so "up to 6 days back" and the year boundary are exact.
 */
import { describe, expect, it } from 'vitest'
import { compactDateLabel, friendlyDateLabel, libraryDateLabel } from '../friendly-date.js'

const NOW = new Date(2026, 11, 8, 14, 32).getTime()
const day = (y: number, m: number, d: number): number => new Date(y, m, d).getTime()
const IT = { today: 'Oggi', yesterday: 'Ieri' }
const EN = { today: 'Today', yesterday: 'Yesterday' }

describe('friendlyDateLabel', () => {
  it.each([
    ['today', day(2026, 11, 8), 'it', 'Oggi'],
    ['yesterday', day(2026, 11, 7), 'it', 'Ieri'],
    ['2 days back is a weekday (Sunday)', day(2026, 11, 6), 'it', 'dom'],
    ['6 days back is still a weekday (Wednesday)', day(2026, 11, 2), 'it', 'mer'],
    ['7 days back is day + month', day(2026, 11, 1), 'it', '1 dic'],
    ['older in the same year', day(2026, 2, 3), 'it', '3 mar'],
  ])('%s', (_name, dayMs, locale, expected) => {
    expect(friendlyDateLabel(dayMs, NOW, locale, IT)).toBe(expected)
  })

  it('the year appears only when it differs from the current one (the year boundary)', () => {
    expect(friendlyDateLabel(day(2026, 0, 1), NOW, 'it', IT)).toBe('1 gen')
    expect(friendlyDateLabel(day(2025, 11, 31), NOW, 'it', IT)).toBe('31 dic 2025')
  })

  it('is spoken in the app locale, not the runtime one', () => {
    expect(friendlyDateLabel(day(2026, 11, 6), NOW, 'en', EN)).toBe('Sun')
    expect(friendlyDateLabel(day(2026, 11, 6), NOW, 'it', IT)).toBe('dom')
    expect(friendlyDateLabel(day(2026, 2, 3), NOW, 'en', EN)).toMatch(/Mar/)
    expect(friendlyDateLabel(day(2026, 11, 8), NOW, 'en', EN)).toBe('Today')
  })

  it('the first day of the new year is "Today" and the last of the old one "Yesterday"', () => {
    const ny = new Date(2027, 0, 1, 9, 0).getTime()
    expect(friendlyDateLabel(day(2027, 0, 1), ny, 'it', IT)).toBe('Oggi')
    expect(friendlyDateLabel(day(2026, 11, 31), ny, 'it', IT)).toBe('Ieri')
    expect(friendlyDateLabel(day(2026, 11, 20), ny, 'it', IT)).toBe('20 dic 2026')
  })
})

describe('libraryDateLabel', () => {
  const LABELS = { ...EN, allDates: 'All dates' }
  it('uses the shared rule', () => {
    expect(libraryDateLabel(day(2026, 11, 8), NOW, 'en', LABELS)).toBe('Today')
    expect(libraryDateLabel(day(2026, 11, 1), NOW, 'en', LABELS)).toMatch(/Dec/)
    expect(libraryDateLabel(day(2025, 11, 31), NOW, 'en', LABELS)).toContain('2025')
  })
  it('no day picked reads "All dates"', () => {
    expect(libraryDateLabel(null, NOW, 'en', LABELS)).toBe('All dates')
  })
})

describe('compactDateLabel (the bar chip)', () => {
  const IT_SHORT = { today: 'Oggi', yesterday: 'Ieri' }
  const EN_SHORT = { today: 'Today', yesterday: 'Yday' }

  it.each([
    ['today', day(2026, 11, 8), 'it', IT_SHORT, 'Oggi'],
    ['yesterday', day(2026, 11, 7), 'it', IT_SHORT, 'Ieri'],
    ['yesterday in English is short', day(2026, 11, 7), 'en', EN_SHORT, 'Yday'],
    ['a weekday is three letters', day(2026, 11, 2), 'it', IT_SHORT, 'mer'],
    ['7 days back is day + month', day(2026, 11, 1), 'it', IT_SHORT, '1 dic'],
    ['the previous year is month + two-digit year', day(2025, 11, 31), 'it', IT_SHORT, 'dic 25'],
    ['the previous year in English', day(2025, 8, 30), 'en', EN_SHORT, 'Sep 25'],
    ['the year boundary: Jan 1 of this year has no year', day(2026, 0, 1), 'it', IT_SHORT, '1 gen'],
  ])('%s', (_name, dayMs, locale, labels, expected) => {
    expect(compactDateLabel(dayMs, NOW, locale, labels)).toBe(expected)
  })

  it('never exceeds six characters', () => {
    for (let back = 0; back < 800; back += 7) {
      const d = new Date(NOW - back * 86_400_000)
      for (const [locale, labels] of [['it', IT_SHORT], ['en', EN_SHORT]] as const) {
        expect(compactDateLabel(d.getTime(), NOW, locale, labels).length).toBeLessThanOrEqual(6)
      }
    }
  })
})
