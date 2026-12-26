/**
 * The unit table of the designer is a twin of the renderer's, and both follow the hub: the same quantity names, the same
 * base unit (the one a value arrives in) and the same factors. A drift here is a wrong number on a widget.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { QUANTITY_BASE, convertUnit, isReadingQuantity } from '@dominevo/types'

import { UNIT_SCALES, convertShown, unitsFor } from '../unit-scales.js'

const swift = readFileSync(join(__dirname, '../../../../modules/push-kit/ios/Core/WidgetFormatting.swift'), 'utf8')

/** `5.0 / 9.0` or `-32.0 * 5.0 / 9.0` as Swift writes it. */
const arithmetic = (text: string): number =>
  text.split('*').map((part) => part.split('/').map(Number).reduce((a, b) => a / b)).reduce((a, b) => a * b)

function swiftScales(): Record<string, Record<string, { factor: number; offset: number }>> {
  const table = /static let scales[^=]*= \[\n([\s\S]*?)\n {2}\]\n/.exec(swift)?.[1] ?? ''
  return Object.fromEntries(
    [...table.matchAll(/ {4}"([^"]+)": \[([\s\S]*?)\n {4}\],/g)].map(([, quantity, body]) => [
      quantity,
      Object.fromEntries([...(body ?? '').matchAll(/"([^"]+)": Scale\(factor: ([^,]+), offset: ([^)]+)\)/g)].map(([, unit, factor, offset]) => [unit, { factor: arithmetic(factor ?? ''), offset: arithmetic(offset ?? '') }])),
    ]),
  )
}

describe('UNIT_SCALES', () => {
  it('is the renderer’s table (WidgetUnits.scales)', () => {
    const native = swiftScales()
    expect(Object.keys(native).sort()).toEqual(Object.keys(UNIT_SCALES).sort())
    for (const [quantity, units] of Object.entries(UNIT_SCALES)) {
      expect(Object.keys(native[quantity] ?? {}), quantity).toEqual(Object.keys(units))
      for (const [unit, scale] of Object.entries(units)) {
        expect(native[quantity]?.[unit]?.factor, `${quantity} ${unit}`).toBeCloseTo(scale.factor, 9)
        expect(native[quantity]?.[unit]?.offset, `${quantity} ${unit}`).toBeCloseTo(scale.offset, 9)
      }
    }
  })

  it('names the hub’s quantities, starts on the hub’s base unit and converts as the hub does', () => {
    for (const quantity of Object.keys(UNIT_SCALES)) {
      expect(isReadingQuantity(quantity), quantity).toBe(true)
      if (!isReadingQuantity(quantity)) continue
      const base = QUANTITY_BASE[quantity]
      expect(unitsFor(quantity)[0], quantity).toBe(base)
      for (const unit of unitsFor(quantity)) expect(convertShown(10, quantity, base, unit), `${quantity} ${unit}`).toBeCloseTo(convertUnit(10, base, unit), 3)
    }
  })
})

describe('unitsFor', () => {
  it('offers only the units of the quantity, and none when there is no choice', () => {
    expect(unitsFor('temperature')).toEqual(['°C', '°F', 'K'])
    expect(unitsFor('pressure')).not.toContain('°C')
    expect(unitsFor('humidity')).toEqual([])
    expect(unitsFor(undefined)).toEqual([])
  })
})
