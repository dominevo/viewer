import { describe, expect, it } from 'vitest'

import { STATION, stationGauge, todayGauge } from '../fixtures/designer-fixtures.js'
import { buildPreviewContent } from '../preview-content.js'
import { TODAY_UNKNOWN, todayAnswerOf, todayReadings, usesToday, withToday } from '../today-ends.js'
import { bindingKey, readingsOf } from '../widget-readings.js'
import { designFromDraft, draftFromRaw, validateDraft } from '../widget-draft.js'

const TEMPERATURE = STATION.values[0]
const DAY = { kind: 'known', extremes: { min: 5, max: 20 } } as const

describe('what a hub answers for today', () => {
  it('tells a hub that does not know the field from one with nothing recorded', () => {
    expect(todayAnswerOf({ value: 12.5 })).toEqual({ kind: 'unknown' })
    expect(todayAnswerOf(null)).toEqual({ kind: 'unknown' })
    expect(todayAnswerOf({ value: 12.5, today: null })).toEqual({ kind: 'known', extremes: null })
    expect(todayAnswerOf({ value: 12.5, today: { min: 5, max: 20, date: '2026-12-26', timeZone: 'Europe/Rome' } })).toEqual(DAY)
  })

  it('writes the extremes in the unit shown, with the decimals of the reading', () => {
    expect([...todayReadings(DAY, TEMPERATURE, null).values()]).toEqual(['5.0 °C', '20.0 °C'])
    expect([...todayReadings(DAY, TEMPERATURE, '°F').values()]).toEqual(['41.0 °F', '68.0 °F'])
    // Humidity has one unit only.
    expect([...todayReadings(DAY, STATION.values[3], null).values()]).toEqual(['5 %', '20 %'])
  })

  it('has no reading, never a zero, when there is no answer', () => {
    for (const answer of [TODAY_UNKNOWN, { kind: 'known', extremes: null } as const]) {
      expect([...todayReadings(answer, TEMPERATURE, null).values()]).toEqual([null, null])
    }
  })
})

describe("today's ends of a gauge", () => {
  it('are written on the value itself, with no source of their own, and read back', () => {
    const draft = todayGauge()
    const design = designFromDraft(draft)
    expect(design.sources).toHaveLength(1)
    expect(design.sources[0]?.range).toEqual({ min: { kind: 'today', of: 'min' }, max: { kind: 'today', of: 'max' } })
    expect(draftFromRaw(design)).toEqual(draft)
    expect(validateDraft(draft)).toEqual({})
  })

  it('are drawn from the answer, and left out without one', () => {
    const byId = new Map([[STATION.id, STATION]])
    const draft = todayGauge()
    const content = (readings: ReadonlyMap<string, string | null>): ReturnType<typeof buildPreviewContent> =>
      buildPreviewContent(draft, new Map([...readingsOf(draft, byId), ...readings]), bindingKey)
    const drawn = content(todayReadings(DAY, TEMPERATURE, null))
    expect([drawn.low, drawn.high]).toEqual(['5', '20'])
    expect(drawn.fraction).toBeCloseTo(0.5)
    const empty = content(todayReadings(TODAY_UNKNOWN, TEMPERATURE, null))
    expect([empty.low, empty.high, empty.fraction]).toEqual([null, null, null])
  })

  it('replace both ends, and give back the ones there were', () => {
    const before = stationGauge()
    const on = { ...before, ...withToday(before, true, null, TEMPERATURE) }
    expect(usesToday(before)).toBe(false)
    expect(usesToday(on)).toBe(true)
    expect(withToday(on, false, before, TEMPERATURE)).toBe(before)
    // A stored design has no ends to go back to: the usual ones of a temperature.
    expect(withToday(on, false, null, TEMPERATURE)).toEqual({ rangeMin: { kind: 'fixed', text: '-10' }, rangeMax: { kind: 'fixed', text: '40' } })
    const mixed = { ...on, rangeMin: before.rangeMin }
    expect(withToday(mixed, false, null, undefined)).toEqual({ rangeMin: before.rangeMin, rangeMax: { kind: 'fixed', text: '' } })
  })
})
