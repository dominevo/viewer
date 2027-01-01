import { describe, expect, it } from 'vitest'

import { LINES, lockRows, timeColumn, timePoints, NOTHING, parseSelection, serializeSelection, withLines, type LockAppointment } from '../lock-calendar-model.js'

const four: readonly LockAppointment[] = [
  { time: 'now', title: 'Morning shift', now: true, later: false },
  { time: '16:15', title: 'Delivery', now: false, later: false },
  { time: '18:30', title: 'Dentist', now: false, later: false },
  { time: '06:00', title: 'Wed · Morning shift', now: false, later: true },
]

describe('lock calendar lines', () => {
  it('reads a value stored without the lines, or with a word it does not know, as compact', () => {
    expect(NOTHING.lines).toBe('compact')
    expect(parseSelection('{"hubIds":["family"],"phoneIds":[]}')).toEqual({ hubIds: ['family'], phoneIds: [], lines: 'compact' })
    expect(parseSelection('{"hubIds":["family"],"phoneIds":[],"lines":"huge"}').lines).toBe('compact')
    expect(parseSelection('{"hubIds":[],"phoneIds":[],"lines":"large"}').lines).toBe('large')
  })

  it('writes the lines beside the calendars and changes nothing else with them', () => {
    const picked = { hubIds: ['family'], phoneIds: ['p1'], lines: 'compact' as const }
    const large = withLines(picked, 'large')
    expect(large).toEqual({ hubIds: ['family'], phoneIds: ['p1'], lines: 'large' })
    expect(JSON.parse(serializeSelection(large))).toEqual({ hubIds: ['family'], phoneIds: ['p1'], lines: 'large' })
    expect(parseSelection(serializeSelection(large))).toEqual(large)
  })

  it('is four rows at 13 points or three at 16, as the widget draws them', () => {
    expect(LINES.compact).toEqual({ rows: 4, points: 13 })
    expect(LINES.large).toEqual({ rows: 3, points: 16 })
  })

  it('gives every row to an appointment when nothing lasts all day', () => {
    expect(lockRows(four, [], 'compact', 'today').map((row) => row.title)).toEqual(['Morning shift', 'Delivery', 'Dentist', 'Wed · Morning shift'])
    expect(lockRows(four, [], 'large', 'today')).toHaveLength(3)
  })

  it('puts the all-day events in the last row, the first by name and the others counted', () => {
    const compact = lockRows(four, ['School holidays', 'Fair', 'Market'], 'compact', 'today')
    expect(compact).toHaveLength(4)
    expect(compact[3]).toEqual({ time: 'today', title: 'School holidays', now: false, later: false, more: 2 })
    const large = lockRows(four, ['School holidays'], 'large', 'oggi')
    expect(large.map((row) => row.time)).toEqual(['now', '16:15', 'oggi'])
    expect(large[2]?.more).toBe(0)
    expect(lockRows([], ['School holidays', 'Fair'], 'large', 'today')).toEqual([{ time: 'today', title: 'School holidays', now: false, later: false, more: 1 }])
  })

  it('writes a time wider than its column smaller, never under seven tenths', () => {
    const rows = lockRows([{ time: '10:30\u202FAM', title: 'Standup', now: false, later: false }], [], 'large', 'today')
    const width = timeColumn(rows, 16)
    expect(width).toBe(59)
    expect(timePoints('10:30\u202FAM', 16, width)).toBeCloseTo((16 * 59) / 72.32, 6)
    expect(timePoints('now', 16, width)).toBe(16)
    expect(timePoints('10:30\u202FAM', 16, 20)).toBeCloseTo(11.2, 6)
  })
})
