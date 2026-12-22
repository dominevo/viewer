/** The local copy of the hub's grid rules, pinned against the contract's cases (planning#1431). */
import { describe, expect, it } from 'vitest'

import { GRID_PRESET_SLOTS, gridPresetViolation } from '../grid-preset-rules.js'
import type { GridCell, GridPresetDensity, GridPresetFamily, GridPresetRefusal } from '../grid-preset-types.js'

const cell = (slot: number, span: 1 | 2, deviceId: number): GridCell => ({ slot, span, deviceId })
const check = (family: GridPresetFamily, density: GridPresetDensity, cells: readonly GridCell[]): GridPresetRefusal | null =>
  gridPresetViolation({ family, density, cells })

describe('grid slots, from the types package', () => {
  it('has the contract sizes', () => {
    expect(GRID_PRESET_SLOTS.extended.medium).toEqual({ cols: 2, rows: 1 })
    expect(GRID_PRESET_SLOTS.extended.large).toEqual({ cols: 2, rows: 4 })
    expect(GRID_PRESET_SLOTS.compact.medium).toEqual({ cols: 4, rows: 2 })
    expect(GRID_PRESET_SLOTS.compact.large).toEqual({ cols: 4, rows: 4 })
  })
})

describe('gridPresetViolation', () => {
  it('accepts a body that keeps every rule, and an empty one', () => {
    expect(check('large', 'extended', [cell(0, 2, 101), cell(2, 1, 102), cell(3, 1, 103)])).toBeNull()
    expect(check('medium', 'compact', [])).toBeNull()
  })

  it('refuses a cell past the last slot, a wide one too', () => {
    expect(check('medium', 'extended', [cell(2, 1, 101)])).toBe('slot-out-of-range')
    expect(check('large', 'extended', [cell(7, 2, 101)])).toBe('slot-out-of-range')
  })

  it('refuses a wide cell that starts on an odd column', () => {
    expect(check('large', 'compact', [cell(1, 2, 101)])).toBe('span-misaligned')
    expect(check('large', 'compact', [cell(5, 2, 101)])).toBe('span-misaligned')
    expect(check('large', 'compact', [cell(2, 2, 101)])).toBeNull()
  })

  it('refuses two cells on one slot, a wide cell over a neighbour included', () => {
    expect(check('large', 'extended', [cell(0, 1, 101), cell(0, 1, 102)])).toBe('overlap')
    expect(check('large', 'extended', [cell(0, 2, 101), cell(1, 1, 102)])).toBe('overlap')
  })

  it('refuses a device twice', () => {
    expect(check('large', 'extended', [cell(0, 1, 101), cell(1, 1, 101)])).toBe('duplicate-device')
  })

  it('names range and alignment before overlap and duplicates', () => {
    expect(check('medium', 'extended', [cell(0, 1, 101), cell(0, 1, 101), cell(5, 1, 102)])).toBe('slot-out-of-range')
  })
})
