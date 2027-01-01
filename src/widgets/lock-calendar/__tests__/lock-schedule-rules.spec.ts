/**
 * One set of rules for the lock-screen calendar's rows (planning#1729): the native `DrawSchedule` and the preview's
 * `lockRows` / `timeColumn` / `LINES` are held to the answers of one fixture, which the Swift suite
 * `LockScheduleRulesTests` reads too. A rule changed on one side only turns the other side's run red.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { LINES, LINES_ORDER, lockRows, timeColumn, type LockAppointment, type LockCalendarLines, type LockRow } from '../lock-calendar-model.js'

interface RulesCase {
  readonly name: string
  readonly lines: LockCalendarLines
  readonly today: string
  readonly timed: readonly LockAppointment[]
  readonly allDay: readonly string[]
  readonly rows: readonly LockRow[]
  readonly timeWidth: number
}

interface RulesFixture {
  readonly sizes: Readonly<Record<string, { readonly rows: number; readonly points: number }>>
  readonly cases: readonly RulesCase[]
}

const FIXTURE = new URL('../../../../modules/push-kit/ios/Tests/Fixtures/lock-schedule-rules.json', import.meta.url)
const fixture: RulesFixture = JSON.parse(readFileSync(FIXTURE, 'utf8'))

describe('the lock calendar rows, by the fixture the native widget is held to', () => {
  it('has the rows and the size of every writing', () => {
    expect(Object.keys(fixture.sizes).sort()).toEqual([...LINES_ORDER].sort())
    expect(LINES).toEqual(fixture.sizes)
  })

  it('holds cases', () => {
    expect(fixture.cases.length).toBeGreaterThan(0)
  })

  it.each(fixture.cases.map((entry) => [entry.name, entry] as const))('%s', (_name, entry) => {
    const rows = lockRows(entry.timed, entry.allDay, entry.lines, entry.today)
    expect(rows).toEqual(entry.rows)
    expect(timeColumn(rows, LINES[entry.lines].points)).toBeCloseTo(entry.timeWidth, 6)
  })
})
