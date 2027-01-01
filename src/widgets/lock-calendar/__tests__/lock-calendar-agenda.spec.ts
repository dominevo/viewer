import { describe, expect, it } from 'vitest'

import { lockAgenda, type AgendaEvent, type AgendaWords } from '../lock-calendar-agenda.js'
import { previewShown } from '../LockCalendarPreview.js'

const HOUR = 3_600_000
// A Monday, 09:00 local.
const now = new Date(2027, 0, 4, 9, 0).getTime()
const midnight = new Date(2027, 0, 4).getTime()

const words: AgendaWords = {
  now: 'now',
  today: 'today',
  time: (ms) => `${String(new Date(ms).getHours()).padStart(2, '0')}:${String(new Date(ms).getMinutes()).padStart(2, '0')}`,
  weekday: (ms) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(ms).getDay()] ?? '',
}

function event(title: string, startHour: number, hours = 1, allDay = false): AgendaEvent {
  const startMs = midnight + startHour * HOUR
  return { id: `${title}-${startHour}`, calendarId: 'c', title, startMs, endMs: startMs + hours * HOUR, allDay }
}

describe('the lock calendar agenda', () => {
  it('writes the running event under "now", the next ones under their time, in order', () => {
    const agenda = lockAgenda([event('Dentist', 18.5), event('Shift', 8, 4), event('Delivery', 16.25)], now, words)
    expect(agenda.timed).toEqual([
      { time: 'now', title: 'Shift', now: true, later: false },
      { time: '16:15', title: 'Delivery', now: false, later: false },
      { time: '18:30', title: 'Dentist', now: false, later: false },
    ])
    expect(agenda.allDay).toEqual([])
  })

  it('leaves out what has ended, and names the weekday of an event on another day', () => {
    const agenda = lockAgenda([event('Over', 7), event('Shift', 54)], now, words)
    expect(agenda.timed).toEqual([{ time: '06:00', title: 'Wed \u00B7 Shift', now: false, later: true }])
  })

  it('hands over four appointments at most, and each event once', () => {
    const many = [10, 11, 12, 13, 14].map((hour) => event('Visit', hour))
    const agenda = lockAgenda([...many, ...many], now, words)
    expect(agenda.timed.map((row) => row.time)).toEqual(['10:00', '11:00', '12:00', '13:00'])
  })

  it('keeps today\u2019s all-day events apart, one that started earlier included, tomorrow\u2019s not', () => {
    const agenda = lockAgenda([event('Fair', 0, 24, true), event('Holidays', -48, 96, true), event('Market', 24, 24, true)], now, words)
    expect(agenda.allDay).toEqual(['Holidays', 'Fair'])
    expect(agenda.timed).toEqual([])
  })
})

describe('what the preview says it draws', () => {
  const some = { timed: [{ time: 'now', title: 'Shift', now: true, later: false }], allDay: [] }
  const nothing = { timed: [], allDay: [] }
  const none = { kind: 'none' } as const
  const answered = { kind: 'answered', events: [] } as const

  it('draws the person\u2019s own events when the hub gave some', () => {
    expect(previewShown({ hub: answered, phone: none }, some)).toBe('own')
    expect(previewShown({ hub: answered, phone: { kind: 'unsupported' } }, some)).toBe('ownHubOnly')
  })

  it('draws samples, and says why, when there is nothing of the person\u2019s to draw', () => {
    expect(previewShown({ hub: none, phone: none }, null)).toBe('sample')
    expect(previewShown({ hub: none, phone: { kind: 'unsupported' } }, null)).toBe('samplePhone')
    expect(previewShown({ hub: answered, phone: none }, nothing)).toBe('sampleEmpty')
    expect(previewShown({ hub: answered, phone: { kind: 'unsupported' } }, nothing)).toBe('samplePhone')
    expect(previewShown({ hub: { kind: 'unreachable' }, phone: none }, null)).toBe('sampleOffline')
  })

  it('draws neither while the hub has not answered', () => {
    expect(previewShown({ hub: { kind: 'loading' }, phone: { kind: 'unsupported' } }, null)).toBe('loading')
  })
})
