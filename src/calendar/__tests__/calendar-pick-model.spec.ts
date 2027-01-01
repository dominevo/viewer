import { describe, expect, it } from 'vitest'
import { minuteChoices, withClockOf, withDayOf } from '../calendar-pick-model.js'

const local = (y: number, m: number, d: number, h = 0, min = 0): number => new Date(y, m - 1, d, h, min).getTime()

describe('withDayOf', () => {
  it('moves the day and keeps the wall clock, across a month end', () => {
    expect(withDayOf(local(2026, 12, 20, 14, 35), local(2027, 1, 3))).toBe(local(2027, 1, 3, 14, 35))
  })
})

describe('withClockOf', () => {
  it('sets the clock and keeps the day', () => {
    expect(withClockOf(local(2026, 12, 20, 14, 35), 9, 5)).toBe(local(2026, 12, 20, 9, 5))
  })
})

describe('minuteChoices', () => {
  it('offers every five minutes', () => {
    expect(minuteChoices(30)).toHaveLength(12)
  })
  it('offers every minute when asked a step of one', () => {
    expect(minuteChoices(7, 1)).toEqual(Array.from({ length: 60 }, (_, minute) => minute))
  })
  it('keeps an off-step minute selectable, in order', () => {
    const choices = minuteChoices(7)
    expect(choices).toContain(7)
    expect([...choices].sort((a, b) => a - b)).toEqual(choices)
    expect(choices).toHaveLength(13)
  })
})
