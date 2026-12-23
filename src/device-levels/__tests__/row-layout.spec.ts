import { describe, expect, it } from 'vitest'

import { compactRight, fitParts, layoutHead, listColumns, rowDensity, showsLabels } from '../row-layout.js'

describe('listColumns', () => {
  it('draws two columns from 480 px of the list itself, one below and while unmeasured', () => {
    expect(listColumns(null)).toBe(1)
    expect(listColumns(479)).toBe(1)
    expect(listColumns(480)).toBe(2)
    expect(listColumns(1200)).toBe(2)
  })
})

describe('rowDensity', () => {
  it('is compact in one column, regular in two, and undecided while the list is unmeasured', () => {
    expect(rowDensity(null)).toBeNull()
    expect(rowDensity(320)).toBe('compact')
    expect(rowDensity(479)).toBe('compact')
    expect(rowDensity(480)).toBe('regular')
  })
})

describe('compactRight', () => {
  // The hub's Row design: every button is `keep` (0), the stepper is droppable (10).
  const KEEP = { priority: 0, group: null }
  const STEPPER = { priority: 10 }

  it('keeps the stepper and the one button (light, fan, climate, speaker)', () => {
    expect(compactRight({ actions: [KEEP], stepper: STEPPER })).toEqual({ actions: [true], stepper: true })
  })
  it('keeps the three buttons of a cover and drops its stepper: the hub keeps buttons and lets the stepper go', () => {
    expect(compactRight({ actions: [KEEP, KEEP, KEEP], stepper: STEPPER })).toEqual({ actions: [true, true, true], stepper: false })
  })
  it('keeps a decided pair together (unlock and open latch, start and dock)', () => {
    expect(compactRight({ actions: [KEEP, KEEP], stepper: null })).toEqual({ actions: [true, true], stepper: false })
  })
  it('keeps a lone button, and nothing for a device with no control', () => {
    expect(compactRight({ actions: [KEEP], stepper: null })).toEqual({ actions: [true], stepper: false })
    expect(compactRight({ actions: [], stepper: null })).toEqual({ actions: [], stepper: false })
  })
  it('keeps a stepper alone', () => {
    expect(compactRight({ actions: [], stepper: STEPPER })).toEqual({ actions: [], stepper: true })
  })
  it('drops a droppable button before a more important stepper, by the hub priority', () => {
    expect(compactRight({ actions: [KEEP, { priority: 20, group: null }], stepper: STEPPER })).toEqual({ actions: [true, false], stepper: true })
  })
  it('never draws more than three buttons, the first ones in the hub order', () => {
    expect(compactRight({ actions: [KEEP, KEEP, KEEP, KEEP], stepper: null }).actions).toEqual([true, true, true, false])
  })

  // Grouped setting switches (a fan's two oscillation switches) are the device page's on a compact row (planning#1524).
  const SWITCH = { priority: 0, group: 'osc.switches' }
  it('never keeps a grouped switch, even one the hub never drops, and gives it no slot', () => {
    expect(compactRight({ actions: [KEEP, SWITCH, SWITCH], stepper: STEPPER })).toEqual({ actions: [true, false, false], stepper: true })
  })
  it('never keeps a grouped switch the hub ranks above the stepper either', () => {
    const early = { priority: 5, group: 'osc.switches' }
    expect(compactRight({ actions: [KEEP, early, early], stepper: STEPPER })).toEqual({ actions: [true, false, false], stepper: true })
  })
  it('counts the three slots over the plain actions only, wherever the group sits among them', () => {
    expect(compactRight({ actions: [SWITCH, SWITCH, KEEP, KEEP, KEEP, KEEP], stepper: null }).actions).toEqual([false, false, true, true, true, false])
    expect(compactRight({ actions: [SWITCH, SWITCH], stepper: null })).toEqual({ actions: [false, false], stepper: false })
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
