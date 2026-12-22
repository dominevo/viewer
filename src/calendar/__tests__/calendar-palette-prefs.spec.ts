import { describe, expect, it } from 'vitest'
import { CALENDAR_PALETTE, nearestSlot, slotFor } from '../calendar-palette.js'
import { THEME } from '../../theme/tokens.js'
import { CALENDAR_PREFS_DEFAULTS, isHidden, parseCalendarPrefs, withHidden, withMonthMode, withSlot, withView } from '../calendar-prefs.js'

describe('nearestSlot', () => {
  it('maps each slot exact dark colour to itself', () => {
    for (const slot of CALENDAR_PALETTE) expect(nearestSlot(THEME.dark[slot])).toBe(slot)
  })
  it('maps a hub colour to the nearest token, not the first', () => {
    expect(nearestSlot('#3b82f6')).toBe('info')
    expect(nearestSlot('#16a34a')).toBe('success')
  })
  it('falls back to the first slot for a colour it cannot read', () => {
    expect(nearestSlot('blue')).toBe('primary')
  })
  it('prefers the person choice over the hub colour', () => {
    expect(slotFor('#3b82f6', 'danger')).toBe('danger')
    expect(slotFor('#3b82f6', undefined)).toBe('info')
  })
})

describe('calendar prefs', () => {
  it('drops an unknown slot and a malformed entry, keeps the rest', () => {
    const prefs = parseCalendarPrefs({ calendars: { a: { slot: 'info', hidden: true }, b: { slot: 'chartreuse' }, c: 7 } })
    expect(prefs.calendars).toEqual({ a: { slot: 'info', hidden: true } })
  })
  it('reads anything that is not a document as the defaults', () => {
    expect(parseCalendarPrefs(null)).toBe(CALENDAR_PREFS_DEFAULTS)
    expect(parseCalendarPrefs({ calendars: 3 })).toEqual(CALENDAR_PREFS_DEFAULTS)
  })
  it('keeps a known view, falls back from an unknown one, and keeps the view when a calendar changes', () => {
    expect(parseCalendarPrefs({ calendars: {}, view: 'week' }).view).toBe('week')
    expect(parseCalendarPrefs({ calendars: {}, view: 'year' }).view).toBe('month')
    expect(withHidden(withView(CALENDAR_PREFS_DEFAULTS, 'agenda'), 'a', true).view).toBe('agenda')
  })
  it('the month mode defaults to compact, survives a calendar change, and reads a document stored before it existed', () => {
    expect(CALENDAR_PREFS_DEFAULTS.monthMode).toBe('compact')
    expect(parseCalendarPrefs({ calendars: {}, view: 'week' }).monthMode).toBe('compact')
    expect(parseCalendarPrefs({ calendars: {}, monthMode: 'expanded' }).monthMode).toBe('expanded')
    expect(parseCalendarPrefs({ calendars: {}, monthMode: 'huge' }).monthMode).toBe('compact')
    expect(parseCalendarPrefs({ monthMode: 'expanded' }).monthMode).toBe('expanded')
    expect(withHidden(withMonthMode(CALENDAR_PREFS_DEFAULTS, 'expanded'), 'a', true).monthMode).toBe('expanded')
  })
  it('hides and shows without leaving an empty entry behind, and keeps the colour', () => {
    const hidden = withHidden(withSlot(CALENDAR_PREFS_DEFAULTS, 'a', 'info'), 'a', true)
    expect(isHidden(hidden, 'a')).toBe(true)
    const shown = withHidden(hidden, 'a', false)
    expect(shown.calendars).toEqual({ a: { slot: 'info' } })
    expect(withHidden(CALENDAR_PREFS_DEFAULTS, 'z', true).calendars).toEqual({ z: { hidden: true } })
    expect(withHidden(withHidden(CALENDAR_PREFS_DEFAULTS, 'z', true), 'z', false).calendars).toEqual({})
  })
})
