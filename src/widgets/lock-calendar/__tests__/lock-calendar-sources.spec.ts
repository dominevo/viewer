/**
 * The preview of the lock-screen calendar draws the hub's events and the iPhone's own together (planning#1729). The two
 * answer apart: what one could not give never hides what the other did, and the sentence under the preview says which.
 */
import { describe, expect, it } from 'vitest'

import { localDates, lockAgenda, type AgendaEvent, type AgendaWords } from '../lock-calendar-agenda.js'
import { previewShown } from '../LockCalendarPreview.js'
import { ownEvents, type HubPreviewEvents, type PhonePreviewEvents } from '../lock-calendar-sources.js'

// A person ahead of UTC, whatever the machine: every date below is made after this line.
process.env['TZ'] = 'Europe/Rome'

const HOUR = 3_600_000
const now = new Date(2027, 0, 4, 10, 0).getTime()
const words: AgendaWords = { now: 'now', today: 'Today', time: (ms) => `${new Date(ms).getHours()}h`, weekday: () => 'Wed' }

const hubEvent: AgendaEvent = { id: 'e1', calendarId: 'family', title: 'Swimming', startMs: now + HOUR, endMs: now + 2 * HOUR }
const phoneEvent: AgendaEvent = { id: 'e1', calendarId: 'family', title: 'Dentist', startMs: now + 3 * HOUR, endMs: now + 4 * HOUR, source: 'phone' }

const NONE = { kind: 'none' } as const
const hubGave = (...events: AgendaEvent[]): HubPreviewEvents => ({ kind: 'answered', events })
const phoneGave = (...events: AgendaEvent[]): PhonePreviewEvents => ({ kind: 'answered', events })
const shown = (hub: HubPreviewEvents, phone: PhonePreviewEvents): string => {
  const own = ownEvents({ hub, phone })
  return previewShown({ hub, phone }, own === null ? null : lockAgenda(own, now, words))
}

describe('the events the preview draws', () => {
  it('are the hub\u2019s and the phone\u2019s together, two calendars with one id kept apart', () => {
    const own = ownEvents({ hub: hubGave(hubEvent), phone: phoneGave(phoneEvent) })
    expect(lockAgenda(own ?? [], now, words).timed.map((row) => row.title)).toEqual(['Swimming', 'Dentist'])
  })

  it('are those of the source that answered when the other did not', () => {
    expect(ownEvents({ hub: { kind: 'unreachable' }, phone: phoneGave(phoneEvent) })).toEqual([phoneEvent])
    expect(ownEvents({ hub: hubGave(hubEvent), phone: { kind: 'unreachable' } })).toEqual([hubEvent])
    expect(ownEvents({ hub: hubGave(hubEvent), phone: { kind: 'unsupported' } })).toEqual([hubEvent])
  })

  it('are unknown, not none, when no source answered', () => {
    expect(ownEvents({ hub: NONE, phone: NONE })).toBeNull()
    expect(ownEvents({ hub: { kind: 'unreachable' }, phone: { kind: 'unsupported' } })).toBeNull()
  })
})

describe('the sentence under the preview, with both sources', () => {
  it('says nothing more when every ticked source answered', () => {
    expect(shown(hubGave(hubEvent), phoneGave(phoneEvent))).toBe('own')
    expect(shown(NONE, phoneGave(phoneEvent))).toBe('own')
    expect(shown(hubGave(hubEvent), NONE)).toBe('own')
  })

  it('draws the hub\u2019s events and says the phone\u2019s could not be read', () => {
    expect(shown(hubGave(hubEvent), { kind: 'unreachable' })).toBe('ownNoPhone')
  })

  it('draws the phone\u2019s events and says the hub cannot be reached', () => {
    expect(shown({ kind: 'unreachable' }, phoneGave(phoneEvent))).toBe('ownNoHub')
  })

  it('keeps the earlier sentences on a binary that cannot read the phone\u2019s events', () => {
    expect(shown(hubGave(hubEvent), { kind: 'unsupported' })).toBe('ownHubOnly')
    expect(shown(hubGave(), { kind: 'unsupported' })).toBe('samplePhone')
    expect(shown(NONE, { kind: 'unsupported' })).toBe('samplePhone')
    expect(shown({ kind: 'unreachable' }, { kind: 'unsupported' })).toBe('sampleOffline')
  })

  it('draws samples and says why when nothing of the person\u2019s can be drawn', () => {
    expect(shown(NONE, NONE)).toBe('sample')
    expect(shown(hubGave(), phoneGave())).toBe('sampleEmpty')
    expect(shown(NONE, phoneGave())).toBe('sampleEmpty')
    expect(shown({ kind: 'unreachable' }, phoneGave())).toBe('sampleOffline')
    expect(shown(hubGave(), { kind: 'unreachable' })).toBe('samplePhoneFailed')
    expect(shown(NONE, { kind: 'unreachable' })).toBe('samplePhoneFailed')
  })

  it('draws nothing while a ticked source has not answered', () => {
    expect(shown({ kind: 'loading' }, phoneGave(phoneEvent))).toBe('loading')
    expect(shown(hubGave(hubEvent), { kind: 'loading' })).toBe('loading')
  })
})

describe('an all-day event of the hub', () => {
  // The hub writes an all-day event as UTC midnights; the agenda, like the phone, reads local ones.
  const fair: AgendaEvent = { id: 'fair', calendarId: 'family', title: 'Fair', startMs: Date.UTC(2027, 0, 3), endMs: Date.UTC(2027, 0, 4), allDay: true }

  it('is moved to the local midnights of its dates', () => {
    expect(localDates(fair)).toEqual({ ...fair, startMs: new Date(2027, 0, 3).getTime(), endMs: new Date(2027, 0, 4).getTime() })
  })

  it('is not today\u2019s the day after it, for a person ahead of UTC', () => {
    expect(new Date(2027, 0, 4).getTime()).not.toBe(Date.UTC(2027, 0, 4))
    expect(lockAgenda([localDates(fair)], now, words).allDay).toEqual([])
    const today = { ...fair, startMs: Date.UTC(2027, 0, 4), endMs: Date.UTC(2027, 0, 5) }
    expect(lockAgenda([localDates(today)], now, words).allDay).toEqual(['Fair'])
  })

  it('that ends where it starts is one day long, and a timed event is left as it is', () => {
    const point = { ...fair, endMs: fair.startMs }
    expect(localDates(point).endMs).toBe(new Date(2027, 0, 4).getTime())
    expect(localDates(hubEvent)).toBe(hubEvent)
  })
})
