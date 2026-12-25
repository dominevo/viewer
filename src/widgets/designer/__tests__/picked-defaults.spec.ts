import { QUANTITY_BASE } from '@dominevo/types'
import { describe, expect, it } from 'vitest'

import { STATION } from '../fixtures/designer-fixtures.js'
import { NOTHING_FILLED, SUGGESTED_ENDS, suggestedEnds, withPickedDefaults } from '../picked-defaults.js'
import { newDraft } from '../widget-draft.js'

const option = (path: string) => STATION.values.find((v) => v.path === path)
const gauge = newDraft('w1', 'watch', 'gauge')

describe('the suggested ends', () => {
  it('are written in the base unit of a quantity the hub knows', () => {
    const base = new Map(Object.entries(QUANTITY_BASE))
    for (const [quantity, ends] of Object.entries(SUGGESTED_ENDS)) {
      expect(base.get(quantity), quantity).toBe(ends.unit)
      expect(ends.min).toBeLessThan(ends.max)
    }
  })

  it('come in the unit the widget shows', () => {
    expect(suggestedEnds(option('temperature'), null)).toEqual({ min: '-10', max: '40' })
    expect(suggestedEnds(option('temperature'), '°F')).toEqual({ min: '14', max: '104' })
    expect(suggestedEnds(option('humidity'), null)).toEqual({ min: '0', max: '100' })
    expect(suggestedEnds(option('uvIndex'), null)).toBeNull()
  })

  it('replace only what a pick filled in, and never one end alone', () => {
    const first = withPickedDefaults(gauge, option('temperature'), 'Weather station', NOTHING_FILLED)
    expect(first.draft).toMatchObject({ name: 'Weather station', rangeMin: { text: '-10' }, rangeMax: { text: '40' } })
    const typed = { ...first.draft, rangeMax: { kind: 'fixed', text: '35' } as const }
    expect(withPickedDefaults(typed, option('pressure'), 'Weather station', first.filled).draft).toMatchObject({ rangeMin: { text: '-10' }, rangeMax: { text: '35' } })
    expect(withPickedDefaults(first.draft, option('pressure'), 'Other', first.filled).draft).toMatchObject({ name: 'Other', rangeMin: { text: '980' }, rangeMax: { text: '1040' } })
  })
})
