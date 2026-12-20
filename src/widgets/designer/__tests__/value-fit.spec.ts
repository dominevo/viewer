import type { DeviceSearchItem, DeviceValueOption } from '@dominevo/types'
import { describe, expect, it } from 'vitest'
import { fittingEnds, fittingItems, fits, isNumeric, rangeEndFits, readingNumber, searchRequiresFor } from '../value-fit.js'

const option = (reading: string | null, quantity?: string): DeviceValueOption => ({ cap: 'sensor', path: 'x', label: 'X', reading, ...(quantity === undefined ? {} : { quantity }) }) as DeviceValueOption
const item = (id: number, values: DeviceValueOption[], compatible = true): DeviceSearchItem => ({ id, name: `d${String(id)}`, compatible, values }) as unknown as DeviceSearchItem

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
