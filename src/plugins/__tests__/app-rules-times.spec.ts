/** The send times of a rule: a schedule of one-minute windows, read as clock times on weekdays and written back (planning#1504). */
import { describe, expect, it } from 'vitest'

import i18n from '../../app/i18n.js'
import { daysText, sendTimesOf, timesText, withSendTimes } from '../app-rules-times.js'

const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
const en = i18n.getFixedT('en')
const it_ = i18n.getFixedT('it')

describe('sendTimesOf', () => {
  it('a window sends when it ends', () => {
    expect(sendTimesOf({ windows: [{ days: [1, 2], startMinute: 449, endMinute: 450 }] })).toEqual([{ days: [1, 2], minute: 450 }])
  })

  it('midnight belongs to the day after the window starts', () => {
    expect(sendTimesOf({ windows: [{ days: [0, 6], startMinute: 1439, endMinute: 0 }] })).toEqual([{ days: [0, 1], minute: 0 }])
    expect(sendTimesOf({ windows: [{ days: [6], startMinute: 1439, endMinute: 1440 }] })).toEqual([{ days: [0], minute: 0 }])
  })

  it('nothing stored is no time', () => {
    expect(sendTimesOf(null)).toEqual([])
    expect(sendTimesOf(undefined)).toEqual([])
  })

  it.each([
    ['not a schedule', 'x'],
    ['no windows', {}],
    ['inverted', { invert: true, windows: [{ days: [1], startMinute: 1, endMinute: 2 }] }],
    ['a window that follows the sun', { windows: [{ days: [1], startMinute: 1, endMinute: 2, between: {} }] }],
    ['a day out of the week', { windows: [{ days: [7], startMinute: 1, endMinute: 2 }] }],
    ['a minute out of the day', { windows: [{ days: [1], startMinute: 1, endMinute: 1441 }] }],
  ])('%s cannot be shown as times', (_name, schedule) => {
    expect(sendTimesOf(schedule)).toBeNull()
  })
})

describe('withSendTimes', () => {
  it('writes one-minute windows and keeps the other settings of the schedule', () => {
    const stored = { timezone: 'Europe/Rome', windows: [{ days: [1], startMinute: 1, endMinute: 2 }] }
    expect(withSendTimes(stored, [{ days: [5, 1], minute: 450 }, { days: [0], minute: 0 }])).toEqual({
      timezone: 'Europe/Rome',
      windows: [
        { days: [1, 5], startMinute: 449, endMinute: 450 },
        { days: [6], startMinute: 1439, endMinute: 0 },
      ],
    })
  })

  it('reads back what it wrote', () => {
    const times = [{ days: [0, 3], minute: 0 }, { days: EVERY_DAY, minute: 1439 }]
    expect(sendTimesOf(withSendTimes(null, times))).toEqual(times)
  })
})

describe('in words', () => {
  it('the days, Monday first', () => {
    expect(daysText(it_, 'it', EVERY_DAY)).toBe('tutti i giorni')
    expect(daysText(it_, 'it', [1, 2, 3, 4, 5])).toBe('da lunedì a venerdì')
    expect(daysText(it_, 'it', [0, 6])).toBe('sabato e domenica')
    expect(daysText(it_, 'it', [0, 5, 6])).toBe('da venerdì a domenica')
    expect(daysText(it_, 'it', [1, 3, 5])).toBe('lunedì, mercoledì e venerdì')
    expect(daysText(en, 'en', [0])).toBe('Sunday')
    expect(daysText(en, 'en', [1, 2, 3])).toBe('Monday to Wednesday')
  })

  it('the times, each with its days', () => {
    expect(timesText(it_, 'it', [{ days: [1, 2, 3, 4, 5], minute: 450 }, { days: [0, 6], minute: 540 }])).toBe('07:30 da lunedì a venerdì · 09:00 sabato e domenica')
    expect(timesText(en, 'en', [])).toBe('No time chosen')
  })
})
