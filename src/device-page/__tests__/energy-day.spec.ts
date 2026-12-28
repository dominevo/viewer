/** A day of an energy system from its recorded values (planning#1422): the totals are held to the hub's own functions. */
import * as hub from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { energyStatus } from '../fixtures/status-answers.js'
import { dayReading, flowAnswer, type DayResults } from '../energy-day.js'
import type { HistoryAnswer, HistoryPoint } from '../history/charts/series.js'

const FROM = new Date(2027, 0, 14).getTime()
const TO = new Date(2027, 0, 15).getTime()
const HOUR = 3_600_000
const DAY = 24 * HOUR

interface Row {
  readonly t: number
  readonly last: number | null
  readonly delta?: number | null
}
function result(rows: readonly Row[], before: { readonly t: number; readonly value: number } | null = null, truncated = false): hub.DeviceHistoryQueryResult {
  const points = rows.map(({ t, last, delta = null }) => ({ t, samples: 1, mean: last, twMean: null, min: 0, max: 0, last, delta, state: null, states: null }))
  return { resolution: '5m', truncated, series: [{ scope: '', before: before === null ? null : { ...before, state: null }, points, derivedFrom: null }] }
}
const grew = (...deltas: readonly number[]): hub.DeviceHistoryQueryResult => result(deltas.map((delta, i) => ({ t: FROM + (i + 8) * HOUR, last: 100 + i, delta })))
const full: DayResults = {
  'solar.energyKwh': grew(4, 5.5),
  'grid.importKwh': grew(2.2),
  'grid.exportKwh': grew(1.1, 0.4),
  'storage.chargedKwh': grew(3),
  'storage.dischargedKwh': grew(2.5),
  'heatPump.energyKwh': grew(1.7),
}
const live = energyStatus(TO + DAY)

describe('the totals of a past day', () => {
  it('are what each counter grew by, and claim nothing of what flowed or of the house', () => {
    expect(dayReading(full, live, null, { from: FROM, to: TO })).toEqual({
      solar: { powerW: null, todayKwh: 9.5 },
      grid: { powerW: null, importTodayKwh: 2.2, exportTodayKwh: 1.5 },
      house: null,
      heatPump: { powerW: null, todayKwh: 1.7 },
      storage: { stateOfChargePct: null, storedKwh: null, powerW: null, chargedTodayKwh: 3, dischargedTodayKwh: 2.5, healthPct: null },
    })
  })
  it('leave out a branch the system records nothing of, and are none when no counter says anything', () => {
    expect(dayReading({ 'grid.importKwh': full['grid.importKwh'] }, live, null, { from: FROM, to: TO })).toMatchObject({ solar: null, storage: null, heatPump: null, grid: { importTodayKwh: 2.2, exportTodayKwh: null } })
    expect(dayReading({ 'solar.energyKwh': result([]) }, live, null, { from: FROM, to: TO })).toBeNull()
    expect(dayReading({}, live, null, { from: FROM, to: TO })).toBeNull()
  })
  it('do not add up an answer the hub cut short', () => {
    expect(dayReading({ ...full, 'solar.energyKwh': { ...grew(4), truncated: true } }, live, null, { from: FROM, to: TO })?.solar?.todayKwh).toBeNull()
  })
  it('take the linked heat pump in place of the system\'s own, also where it is not known', () => {
    expect(dayReading(full, live, { electricalKwh: 2.9 }, { from: FROM, to: TO })?.heatPump).toEqual({ powerW: null, todayKwh: 2.9 })
    expect(dayReading(full, live, { electricalKwh: null }, { from: FROM, to: TO })?.heatPump).toEqual({ powerW: null, todayKwh: null })
  })

  // Written only when it moves: one that stood for days leaves no row, like one that died.
  const stood = result([], { t: FROM - 3 * DAY, value: 3990 })
  const heard = result([{ t: TO - HOUR / 2, last: 40 }])
  it.each([
    ['says the same now, and its meter was heard', stood, heard, live, 0],
    ['says another value now', result([], { t: FROM - 3 * DAY, value: 3989 }), heard, live, null],
    ['belongs to a meter that was silent', stood, result([{ t: FROM + HOUR, last: 40 }]), live, null],
    ['is not said by the system now', stood, heard, null, null],
    ['is compared with a reading older than the day', stood, heard, { ...live, lastFetchedAt: FROM }, null],
  ])('a counter that stood for days and %s', (_what, exported, power, now, expected) => {
    const read: DayResults = { 'grid.exportKwh': exported, 'grid.powerW': power, 'solar.energyKwh': grew(1) }
    expect(dayReading(read, now, null, { from: FROM, to: TO })?.grid?.exportTodayKwh).toBe(expected)
    const said = now === null || now.lastFetchedAt < TO - 600_000 ? null : now.grid
    const still = hub.stillCounters({ powerLast: hub.lastReadingOf(power), powerNowW: said?.powerW ?? null, isAtRest: false, counters: [{ key: 'x', last: hub.lastReadingOf(exported), lastMoveMs: hub.lastMoveOf(exported), now: said?.exportKwh ?? null }] }, TO)
    expect(hub.counterDayTotal(exported, FROM, still.get('x') ?? null)).toBe(expected)
  })
})

describe('where the energy came from and went to', () => {
  const point = (t: number, mean: number | null): HistoryPoint => ({ t, mean, last: mean, delta: null, state: null, states: null })
  const answer = (points: readonly HistoryPoint[], before: number | null = null): HistoryAnswer => ({ resolution: '5m', before: before === null ? null : { value: before, state: null }, points, cut: false })
  it('is told by the sign of the power, stands until the next reading, and rests below 50 W', () => {
    const own = flowAnswer(answer([point(1, 49), point(2, 50), point(3, -50), point(4, -49), point(5, null)], 900), 'grid')
    expect(own).toMatchObject({ resolution: 'raw', before: { state: 'fromGrid' } })
    expect(own.points.map((p) => p.state)).toEqual([null, 'fromGrid', 'toGrid', null, null])
  })
  it('a battery takes with a positive power, and gives with a negative one', () => {
    expect(flowAnswer(answer([point(1, 800), point(2, -800)]), 'storage').points.map((p) => p.state)).toEqual(['toBattery', 'fromBattery'])
    expect(flowAnswer(answer([]), 'storage').before).toBeNull()
  })
})
