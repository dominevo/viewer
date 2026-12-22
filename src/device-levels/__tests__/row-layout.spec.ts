import { describe, expect, it } from 'vitest'

import { fitParts, layoutHead, listColumns, showsLabels } from '../row-layout.js'

describe('listColumns', () => {
  it('draws two columns from 480 px of the list itself, one below and while unmeasured', () => {
    expect(listColumns(null)).toBe(1)
    expect(listColumns(479)).toBe(1)
    expect(listColumns(480)).toBe(2)
    expect(listColumns(1200)).toBe(2)
  })
})

describe('layoutHead', () => {
  const state = [{ width: 60, priority: 0 }]
  it('keeps the state beside the name while the name keeps 72 px', () => {
    expect(layoutHead({ available: 200, nameWidth: 150, parts: state, gap: 8 }).stateBelow).toBe(false)
  })
  it('puts the state under the name when the name would get under 72 px', () => {
    expect(layoutHead({ available: 120, nameWidth: 150, parts: state, gap: 8 }).stateBelow).toBe(true)
  })
  it('does not fall back for a name shorter than the floor', () => {
    expect(layoutHead({ available: 120, nameWidth: 40, parts: state, gap: 8 }).stateBelow).toBe(false)
  })
  it('drops the optional parts first, the never-dropped one stays', () => {
    const parts = [
      { width: 50, priority: 0 },
      { width: 40, priority: 1 },
    ]
    expect(layoutHead({ available: 150, nameWidth: 150, parts, gap: 8 }).shown).toEqual([true, false])
    expect(layoutHead({ available: 300, nameWidth: 150, parts, gap: 8 }).shown).toEqual([true, true])
  })
})

describe('fitParts', () => {
  it('drops the highest priority number first, ties from the end', () => {
    const parts = [
      { width: 30, priority: 2 },
      { width: 30, priority: 2 },
      { width: 30, priority: 1 },
    ]
    expect(fitParts(parts, 60)).toEqual([true, false, true])
  })
})

describe('showsLabels', () => {
  it('keeps words while the widest button fits its equal share', () => {
    expect(showsLabels(300, [80, 90, 70], 6)).toBe(true)
  })
  it('turns every button to an icon when one does not fit', () => {
    expect(showsLabels(200, [80, 90, 70], 6)).toBe(false)
  })
  it('counts the stepper as a slot', () => {
    expect(showsLabels(200, [80], 6, 3)).toBe(false)
    expect(showsLabels(200, [80], 6, 2)).toBe(true)
  })
})
