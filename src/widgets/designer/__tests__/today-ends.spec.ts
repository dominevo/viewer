import { describe, expect, it } from 'vitest'

import { STATION, everyFormat, stationGauge, todayGauge } from '../fixtures/designer-fixtures.js'
import { buildPreviewContent, previewShows, type PreviewContent } from '../preview-content.js'
import { TODAY_UNKNOWN, todayAnswerOf, todayReadings, usesToday, withToday } from '../today-ends.js'
import { bindingKey, readingsOf } from '../widget-readings.js'
import { designFromDraft, draftFromRaw, newDraft, validateDraft, type WidgetDraft } from '../widget-draft.js'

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

describe("today's extremes under a plain value", () => {
  const station = stationGauge()
  const value: WidgetDraft = { ...newDraft('w1', 'watch', 'value'), name: 'Garden', bindings: station.bindings }

  it('are off by default, and an existing design is written as it was', () => {
    expect(value.showToday).toBe(false)
    const written = designFromDraft(value)
    expect(JSON.stringify(written)).not.toMatch(/today|main\.min/i)
    expect(draftFromRaw(written)).toEqual(value)
  })

  it.each(['watch', 'home'] as const)('are read back on %s as a value, not as the three rows', (place) => {
    const draft: WidgetDraft = { ...everyFormat(value, place), showToday: true }
    const design = designFromDraft(draft)
    expect(design.sources[0]?.range).toEqual({ min: { kind: 'today', of: 'min' }, max: { kind: 'today', of: 'max' } })
    expect(draftFromRaw(design)).toEqual(draft)
    expect(usesToday(draft)).toBe(true)
    expect(usesToday({ ...draft, variant: 'trend' })).toBe(false)
    expect(JSON.stringify(designFromDraft({ ...draft, variant: 'trend' }))).not.toContain('today')
  })

  it('are the numbers when the hub has them, and words when it has none', () => {
    const draft: WidgetDraft = { ...value, showToday: true }
    const content = (answer: ReadonlyMap<string, string | null>): PreviewContent => buildPreviewContent(draft, answer, bindingKey)
    const drawn = content(todayReadings(DAY, TEMPERATURE, null))
    expect([drawn.low, drawn.high, drawn.fraction]).toEqual(['5', '20', null])
    expect([previewShows(drawn, 'main.hasRange'), previewShows(drawn, 'main.lacksToday')]).toEqual([true, false])
    const none = content(todayReadings({ kind: 'known', extremes: null }, TEMPERATURE, null))
    expect([previewShows(none, 'main.hasRange'), previewShows(none, 'main.lacksToday')]).toEqual([false, true])
  })
})
