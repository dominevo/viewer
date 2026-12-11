/**
 * A schedule window's `between` (sun-aware bounds) survives a load -> save from the phone (planning#1129).
 *
 * Zod strips a key the mirror does not declare, and the editor writes the parsed rule back: an unmirrored `between`
 * is a range an edit from the phone silently deletes. The parity spec catches the shape; this one proves the data.
 */
import { describe, expect, it } from 'vitest'
import { NcScheduleSchema, type NcSchedule } from '../notification-center.js'

const WINDOW = { days: [1, 2, 3], startMinute: 1080, endMinute: 420 }

const BOUNDS = [
  { from: { kind: 'clock', hh: 18, mm: 0 }, to: { kind: 'clock', hh: 7, mm: 0 } },
  { from: { kind: 'sun', event: 'sunset', offsetMin: -30 }, to: { kind: 'sun', event: 'sunrise', offsetMin: 30 } },
  { from: { kind: 'date', local: '2026-12-24T18:00' }, to: { kind: 'date', local: '2026-12-25T07:00' } },
  { from: { kind: 'phase', phase: 'night', offsetMin: 0 }, to: { kind: 'phase', phase: 'day', offsetMin: 15 } },
] as const

describe('schedule window between', () => {
  it.each(BOUNDS)('keeps %o through a parse, the wire and a second parse', (between) => {
    const loaded: NcSchedule = NcScheduleSchema.parse({ windows: [{ ...WINDOW, between }], timezone: 'Europe/Rome' })
    expect(loaded.windows[0]?.between).toEqual(between)
    const saved: NcSchedule = NcScheduleSchema.parse(JSON.parse(JSON.stringify(loaded)))
    expect(saved).toEqual(loaded)
  })

  it('leaves a window without between as it was', () => {
    const loaded = NcScheduleSchema.parse({ windows: [WINDOW] })
    expect(loaded.windows[0]).toEqual(WINDOW)
    expect(loaded.windows[0]).not.toHaveProperty('between')
  })

  it('refuses a bound the hub would refuse', () => {
    const bad = { ...WINDOW, between: { from: { kind: 'sun', event: 'noon', offsetMin: 0 }, to: BOUNDS[0].to } }
    expect(NcScheduleSchema.safeParse({ windows: [bad] }).success).toBe(false)
  })
})
