import { DeviceType, type DeviceSearchItem, type DeviceValueOption } from '@dominevo/types'
import { describe, expect, it } from 'vitest'
import { NUMERIC_VALUE_CAPS, STATE_VALUE_CAPS, endsAreFiltered, fittingEnds, fittingItems, fits, isNumeric, rangeEndFits, readingNumber, searchRequiresFor } from '../value-fit.js'

const option = (reading: string | null, quantity?: DeviceValueOption['quantity']): DeviceValueOption => ({ cap: 'sensor', path: 'x', label: 'X', reading, ...(quantity === undefined ? {} : { quantity }) })
const item = (id: number, values: DeviceValueOption[], compatible = true): DeviceSearchItem => ({ id, name: `d${String(id)}`, type: DeviceType.Sensor, location: null, integrationId: null, integrationLabel: null, online: true, disabled: false, compatible, values })

describe('readingNumber', () => {
  it('reads the leading number, with a comma too', () => {
    expect(readingNumber('21.5 °C')).toBe(21.5)
    expect(readingNumber('-3,5')).toBe(-3.5)
    expect(readingNumber('Off')).toBeNull()
    expect(readingNumber(null)).toBeNull()
  })
})

describe('fits', () => {
  it('asks a gauge and a line for a number and lets the others take anything', () => {
    expect(fits('gauge', option('50 %'))).toBe(true)
    expect(fits('gauge', option('Open'))).toBe(false)
    expect(fits('line', option('Open'))).toBe(false)
    expect(fits('value', option('Open'))).toBe(true)
    expect(isNumeric(option('1'))).toBe(true)
  })
})

describe('fittingItems', () => {
  it('hides a device with no fitting value or that is not compatible, and trims the rest', () => {
    const out = fittingItems('gauge', [item(1, [option('5'), option('On')]), item(2, [option('On')]), item(3, [option('7')], false)])
    expect(out.map((i) => i.id)).toEqual([1])
    expect(out[0]?.values).toHaveLength(1)
  })
})

describe('range ends', () => {
  it('needs a number, in the same quantity when both name one', () => {
    expect(rangeEndFits(option('5', 'power'), option('9', 'power'))).toBe(true)
    expect(rangeEndFits(option('5', 'temperature'), option('9', 'power'))).toBe(false)
    expect(rangeEndFits(option('5'), option('9', 'power'))).toBe(true)
    expect(rangeEndFits(option('On'), undefined)).toBe(false)
  })

  it('offers a number sensor whose quantity only points at the device, and hides none for such a gauge', () => {
    expect(rangeEndFits(option('5.3', 'device'), option('9', 'temperature'))).toBe(true)
    expect(rangeEndFits(option('5', 'power'), option('9', 'device'))).toBe(true)
    expect(endsAreFiltered(option('9', 'temperature'))).toBe(true)
    expect(endsAreFiltered(option('9', 'device'))).toBe(false)
    expect(endsAreFiltered(undefined)).toBe(false)
  })

  it('keeps only the devices with an end that fits', () => {
    const out = fittingEnds(option('9', 'power'), [item(1, [option('5', 'power')]), item(2, [option('5', 'temperature')])])
    expect(out.map((i) => i.id)).toEqual([1])
  })
})

describe('searchRequiresFor', () => {
  it('asks the hub for capabilities, never for devices', () => {
    expect(searchRequiresFor('gauge').caps?.length).toBeGreaterThan(0)
    expect(searchRequiresFor('value').caps?.length).toBeGreaterThan(searchRequiresFor('gauge').caps?.length ?? 0)
    expect(searchRequiresFor('camera')).not.toEqual(searchRequiresFor('gauge'))
  })
})

describe('the hand-listed capability names', () => {
  // The types package exports no catalogue of value-carrying caps to compare with: this pins the list's shape so an
  // edit cannot duplicate, misspell or file one cap under both kinds.
  it('are unique, sorted kebab-case names, and a cap is either numeric or a state, never both', () => {
    for (const list of [NUMERIC_VALUE_CAPS, STATE_VALUE_CAPS]) {
      expect(new Set(list).size).toBe(list.length)
      expect([...list]).toEqual([...list].sort())
      for (const cap of list) expect(cap).toMatch(/^[a-z]+(-[a-z]+)*$/)
    }
    expect(NUMERIC_VALUE_CAPS.filter((cap) => STATE_VALUE_CAPS.includes(cap))).toEqual([])
  })

  it('ask the hub for every one of them, per type', () => {
    expect(searchRequiresFor('gauge').caps).toEqual(NUMERIC_VALUE_CAPS)
    expect(searchRequiresFor('value').caps).toEqual([...NUMERIC_VALUE_CAPS, ...STATE_VALUE_CAPS])
  })
})
