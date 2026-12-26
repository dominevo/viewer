/** What a chart draws and says: held values, holes, sums, times in a state, the ticks, and never a zero for what is not known. */
import { describe, expect, it } from 'vitest'

import type { Translate } from '../../../../data/export-format.js'
import { rawAnswer, rawPoint, rawSeries } from '../../../fixtures/past-values.js'
import { barsOf, drawingOf, figureOf, isEmptyDrawing, lineOf, meanOf, statesOf, valueAt } from '../chart-data.js'
import { linePaths, scaleOf } from '../chart-geometry.js'
import { beforeText, figureText, statesText } from '../chart-words.js'
import { DAY_MS, lastDays, midnight, ticksOf, windowBefore, windowOf, withDay } from '../chart-window.js'
import { inOrder, mainSeries, parseHistory, parseSeries, type HistoryAnswer, type Series } from '../series.js'

const HOUR = 3_600_000
const FROM = new Date(2027, 2, 10).getTime()
const DAY = { from: FROM, to: FROM + 24 * HOUR }
const t: Translate = (key, opts) => `${key.split('.').slice(-1)[0] ?? key}${opts === undefined ? '' : `(${Object.values(opts).join(',')})`}`
const wording = { t, language: 'en' }

function series(key: string, kind: string, more: Readonly<Record<string, unknown>> = {}): Series {
  const [one] = parseSeries([rawSeries(key, kind, more)], 'en', 'Energy') ?? []
  if (one === undefined) throw new Error('dropped')
  return one
}
function answer(raw: unknown): HistoryAnswer {
  const parsed = parseHistory(raw, '')
  if (parsed === null) throw new Error('unreadable')
  return parsed
}
const temp = series('cap:climate-control.currentTemp', 'gauge', { unit: '°C' })
const onOff = series('cap:switch.on', 'boolean')

describe('reading', () => {
  it('another shape is unreadable, and a scope the hub does not name has no points', () => {
    expect(parseSeries(null, 'en', 'Energy')).toBeNull()
    expect(parseHistory({ points: [] }, '')).toBeNull()
    expect(parseHistory(rawAnswer('raw', [rawPoint(1)], null, 'other'), '')).toEqual({ resolution: 'raw', before: null, points: [], cut: false })
  })

  it('a field the app knows has its word, any other series the name the hub gives', () => {
    expect(temp.name).toBe('Temperature')
    expect(series('addon:bridge/flow', 'gauge', { displayName: 'Flow', source: 'addon' }).name).toBe('Flow')
  })

  it('the page draws what the device is about, never its battery alone', () => {
    const battery = series('cap:battery.level', 'gauge')
    const power = series('cap:power-meter.power', 'gauge')
    expect(mainSeries([onOff, battery, power, temp])).toBe(temp)
    expect(mainSeries([battery, power])).toBe(power)
    expect(mainSeries([battery, onOff])).toBeNull()
    expect(inOrder([onOff, battery, temp]).map((s) => s.id)).toEqual([temp.id, battery.id, onOff.id])
  })
})

describe('a line', () => {
  it('starts from the value in force before the window and holds the last one to its end', () => {
    const line = lineOf(temp, answer(rawAnswer('raw', [rawPoint(FROM + 12 * HOUR, { last: 21 })], { t: 1, value: 19, state: null })), DAY)
    expect(line[0]).toEqual({ t: DAY.from, v: 19 })
    expect(line[line.length - 1]).toEqual({ t: DAY.to, v: 21 })
    // It stood at 19 until just before the change: no slope across twelve hours.
    expect(valueAt({ kind: 'line', points: line }, FROM + 11.9 * HOUR)).toBe(19)
  })

  it('a producer that went silent leaves a hole', () => {
    const flow = series('addon:bridge/flow', 'gauge', { source: 'addon' })
    const line = lineOf(flow, answer(rawAnswer('1h', [0, 1, 6].map((h) => rawPoint(FROM + h * HOUR, { mean: h })))), DAY)
    expect(line.map((p) => p.v)).toEqual([0, 1, null, 6])
    expect(linePaths(line, DAY, { min: 0, max: 6 }, { width: 100, height: 50, pad: 0 })).toHaveLength(2)
  })

  it('a flat line sits in the middle, and nothing known has no scale', () => {
    expect(linePaths([{ t: DAY.from, v: 5 }, { t: DAY.to, v: 5 }], DAY, { min: 5, max: 5 }, { width: 100, height: 50, pad: 0 })).toEqual(['M0 25L100 25'])
    expect(scaleOf([{ t: 1, v: null }])).toBeNull()
  })

  it('its mean is over its time, not over its points', () => {
    expect(meanOf([{ t: 0, v: 10 }, { t: 9, v: 10 }, { t: 9, v: 20 }, { t: 10, v: 20 }])).toBe(11)
    expect(meanOf([])).toBeNull()
  })
})

describe('what is counted', () => {
  const kwh = series('derived:energy.kwh', 'counter', { unit: 'kWh', source: 'derived' })

  it('adds up per hour of a day, and an hour nobody measured stays unknown', () => {
    const raw = answer(rawAnswer('5m', [rawPoint(FROM, { delta: 0.2 }), rawPoint(FROM + 300_000, { delta: 0.3 }), rawPoint(FROM + 2 * HOUR, { delta: 1 }), rawPoint(FROM + 3 * HOUR)]))
    const bars = barsOf(raw, DAY)
    expect(bars).toHaveLength(24)
    expect(bars.slice(0, 4).map((b) => b.v)).toEqual([0.5, null, 1, null])
    expect(kwh.name).toBe('Energy')
    expect(figureText(kwh, drawingOf(kwh, raw, DAY, DAY.to), wording)).toBe('1.5 kWh')
  })

  it('nothing measured is not zero', () => {
    const none = drawingOf(kwh, answer(rawAnswer('1h', [])), DAY, DAY.to)
    expect(isEmptyDrawing(none)).toBe(true)
    expect(figureOf(none)).toBeNull()
    expect(beforeText(kwh, none, wording)).toBe('beforeUnknown')
  })
})

describe('states', () => {
  it('starts in the state in force and gives the time in each', () => {
    const times = statesOf(onOff, answer(rawAnswer('raw', [rawPoint(FROM + 6 * HOUR, { last: 1 }), rawPoint(FROM + 9.5 * HOUR, { last: 0 })], { t: 1, value: 0, state: null })), DAY)
    expect(times.segments.map((s) => [s.state, (s.to - s.from) / HOUR])).toEqual([['false', 6], ['true', 3.5], ['false', 14.5]])
    expect(statesText(onOff, times.totals, wording)).toBe('on hours(3,30)')
  })

  it('does not invent the state before the first record', () => {
    const times = statesOf(onOff, answer(rawAnswer('raw', [rawPoint(FROM + 6 * HOUR, { last: 1 })])), DAY)
    expect(times.segments[0]?.from).toBe(FROM + 6 * HOUR)
  })

  it('ends now, not at the end of a window that runs a step past it', () => {
    const now = FROM + 20 * HOUR
    const raw = drawingOf(onOff, answer(rawAnswer('raw', [rawPoint(FROM + 19 * HOUR, { last: 1 })], { t: 1, value: 0, state: null })), DAY, now)
    expect(raw).toMatchObject({ kind: 'states', totals: [['false', 19 * HOUR], ['true', HOUR]] })
    const mode = series('cap:climate-control.mode', 'enum')
    const rolled = drawingOf(mode, answer(rawAnswer('1h', [rawPoint(FROM + 19.5 * HOUR, { state: 'heat', states: { heat: HOUR } })])), DAY, now)
    expect(rolled).toMatchObject({ totals: [['heat', 0.5 * HOUR]] })
    // A held line stops there too; a window that is over is drawn whole.
    const line = drawingOf(temp, answer(rawAnswer('raw', [rawPoint(FROM, { last: 21 })])), DAY, now)
    expect(line.kind === 'line' && line.points[line.points.length - 1]?.t).toBe(now)
    expect(drawingOf(onOff, answer(rawAnswer('raw', [rawPoint(FROM, { last: 1 })])), DAY, now + 99 * HOUR)).toMatchObject({ totals: [['true', 24 * HOUR]] })
  })

  it('a rolled-up part is drawn in its longest state and counted exactly', () => {
    const mode = series('cap:climate-control.mode', 'enum')
    const times = statesOf(mode, answer(rawAnswer('1h', [rawPoint(FROM, { state: 'off', states: { heat: 0.75 * HOUR, off: 0.25 * HOUR } })])), DAY)
    expect(times.segments).toEqual([{ from: FROM, to: FROM + HOUR, state: 'heat' }])
    expect(times.totals).toEqual([['heat', 0.75 * HOUR], ['off', 0.25 * HOUR]])
  })
})

describe('periods', () => {
  const now = FROM + 18.51 * HOUR
  const range = lastDays(now, 3)

  it('a preset ends now, moves on in steps, and the one before has its length', () => {
    const week = windowOf('week', now, range)
    expect(week.to - week.from).toBe(7 * DAY_MS)
    expect(week.to).toBeGreaterThanOrEqual(now)
    expect(windowOf('day', FROM + 1000, range)).toEqual(windowOf('day', FROM + 200_000, range))
    expect(windowBefore(week)).toEqual({ from: week.from - 7 * DAY_MS, to: week.from })
  })

  it('chosen days are whole, never past now, and never crossed', () => {
    const custom = windowOf('custom', now, { first: midnight(now, -5), last: midnight(now, -4) })
    expect(custom).toEqual({ from: midnight(now, -5), to: midnight(now, -3) })
    expect(windowOf('custom', now, range).to - now).toBeLessThan(HOUR)
    expect(withDay(range, 'first', midnight(now, 1))).toEqual({ first: midnight(now, 1), last: midnight(now, 1) })
    expect(withDay(range, 'last', midnight(now, -9)).first).toBe(midnight(now, -9))
  })

  it('writes round hours under a day and days under a week', () => {
    expect(ticksOf(DAY, 'en').map((x) => x.label)).toEqual(['00', '06', '12', '18', '00'])
    expect(ticksOf({ from: FROM, to: midnight(FROM, 7) }, 'en').length).toBeLessThanOrEqual(8)
    expect(ticksOf({ from: FROM, to: midnight(FROM, 30) }, 'en').length).toBeLessThanOrEqual(8)
  })
})
