import { describe, expect, it } from 'vitest'

import { STATION, stationGauge } from '../fixtures/designer-fixtures.js'
import { unitChoices, withFittingUnit, withUnit } from '../value-units.js'
import type { WidgetDraft } from '../widget-draft.js'

const [TEMPERATURE, , , HUMIDITY, PRESSURE, UV] = STATION.values
const fixed = (min: string, max: string): WidgetDraft => ({ ...stationGauge(), rangeMin: { kind: 'fixed', text: min }, rangeMax: { kind: 'fixed', text: max } })

describe('unitChoices', () => {
  it('follows the quantity, not the unit field the hub leaves empty', () => {
    expect(unitChoices([TEMPERATURE])).toEqual(['°C', '°F', 'K'])
    expect(unitChoices([PRESSURE])).toContain('hPa')
    expect(unitChoices([HUMIDITY])).toEqual([])
    expect(unitChoices([UV])).toEqual([])
  })

  it('offers nothing for rows of different quantities, or for a value the hub has not answered', () => {
    expect(unitChoices([TEMPERATURE, PRESSURE])).toEqual([])
    expect(unitChoices([TEMPERATURE, undefined])).toEqual([])
    expect(unitChoices([])).toEqual([])
  })
})

describe('withFittingUnit', () => {
  it('drops only a unit that does not fit', () => {
    expect(withFittingUnit({ ...stationGauge(), unit: 'kW' }, [TEMPERATURE]).unit).toBeNull()
    expect(withFittingUnit({ ...stationGauge(), unit: '°F' }, [TEMPERATURE]).unit).toBe('°F')
  })
})

describe('withUnit', () => {
  it('moves the typed ends to the new unit, and back to the hub’s own for Auto', () => {
    const fahrenheit = withUnit(fixed('-10', '40'), '°F', TEMPERATURE)
    expect(fahrenheit).toMatchObject({ unit: '°F', rangeMin: { text: '14' }, rangeMax: { text: '104' } })
    expect(withUnit(fahrenheit, null, TEMPERATURE)).toMatchObject({ unit: null, rangeMin: { text: '-10' }, rangeMax: { text: '40' } })
  })

  it('leaves a device end and an unfinished number alone', () => {
    expect(withUnit(stationGauge(), '°F', TEMPERATURE).rangeMin).toEqual(stationGauge().rangeMin)
    expect(withUnit(fixed('abc', ''), '°F', TEMPERATURE)).toMatchObject({ rangeMin: { text: 'abc' }, rangeMax: { text: '' } })
  })
})
