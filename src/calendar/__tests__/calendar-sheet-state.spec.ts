import { describe, expect, it } from 'vitest'

import { SHEET_CLOSED, isStillShowing, sheetEventId, sheetForEvent, sheetForNew } from '../calendar-sheet-state.js'
import { newEventState } from '../calendar-form-model.js'
import type { CalendarEntry, CalendarEvent } from '../calendar-types.js'

const calendar = (writes: CalendarEntry['writes']): CalendarEntry => ({ id: 'c', name: 'C', source: 'addon', enabled: true, writes, color: '#000', defaultColor: '#000', visible: true })
const event: CalendarEvent = { id: 'e1', calendarId: 'c', title: 'Meeting', startMs: 1_000_000, endMs: 2_000_000 }

describe('which sheet a tap on an event opens', () => {
  it('the edit form when the session may update it', () => {
    const sheet = sheetForEvent(event, calendar(['update', 'delete']), true)
    expect(sheet.kind).toBe('form')
    expect(sheet.kind === 'form' ? sheet.editing : null).toBe(event)
  })
  it('the read-only detail without the feature', () => {
    expect(sheetForEvent(event, calendar(['update']), false).kind).toBe('detail')
  })
  it('the read-only detail when the calendar lists no update, delete-only included', () => {
    expect(sheetForEvent(event, calendar([]), true).kind).toBe('detail')
    expect(sheetForEvent(event, calendar(['delete']), true).kind).toBe('detail')
  })
  it('the read-only detail while the calendar is not listed', () => {
    expect(sheetForEvent(event, undefined, true).kind).toBe('detail')
  })
  it('is ONE state: a form and a detail are never both open', () => {
    const sheets = [SHEET_CLOSED, sheetForEvent(event, calendar(['update']), true), sheetForEvent(event, calendar([]), true), sheetForNew(newEventState(0, 0, 'c'))]
    for (const sheet of sheets) expect(['closed', 'detail', 'form']).toContain(sheet.kind)
  })
})

describe('a delete answered late', () => {
  it('still applies while the same event is open, in the form or the detail', () => {
    expect(isStillShowing(sheetForEvent(event, calendar(['update']), true), 'e1')).toBe(true)
    expect(isStillShowing(sheetForEvent(event, calendar([]), true), 'e1')).toBe(true)
  })
  it('is ignored once the person closed the sheet or opened another event', () => {
    expect(isStillShowing(SHEET_CLOSED, 'e1')).toBe(false)
    expect(isStillShowing(sheetForEvent({ ...event, id: 'e2' }, calendar(['update']), true), 'e1')).toBe(false)
    expect(isStillShowing(sheetForNew(newEventState(0, 0, 'c')), 'e1')).toBe(false)
    expect(sheetEventId(sheetForNew(newEventState(0, 0, 'c')))).toBeNull()
  })
})
