import { describe, expect, it } from 'vitest'
import { toggleMember } from '../chip-selection-model.js'
import { blockBox, initialScrollMinutes, laneBox } from '../time-grid-model.js'

describe('blockBox', () => {
  it('places a block on the hour scale', () => {
    expect(blockBox(9 * 60, 10 * 60 + 30, 40)).toEqual({ top: 360, height: 60 })
  })
  it('never has a negative height', () => {
    expect(blockBox(600, 500, 40).height).toBe(0)
  })
})

describe('laneBox', () => {
  it('splits the width evenly between lanes', () => {
    expect(laneBox(1, 3)).toEqual({ left: 1 / 3, width: 1 / 3 })
    expect(laneBox(0, 1)).toEqual({ left: 0, width: 1 })
  })
  it('treats zero lanes as one', () => {
    expect(laneBox(0, 0).width).toBe(1)
  })
})

describe('initialScrollMinutes', () => {
  it('opens an hour above the earliest block', () => {
    expect(initialScrollMinutes([11 * 60, 9 * 60 + 30], 8 * 60)).toBe(8 * 60)
  })
  it('falls back when there is no block, and never scrolls above midnight', () => {
    expect(initialScrollMinutes([], 8 * 60)).toBe(7 * 60)
    expect(initialScrollMinutes([30], 8 * 60)).toBe(0)
  })
})

describe('toggleMember', () => {
  const days = [0, 1, 2, 3, 4, 5, 6]
  it('adds in the order of the universe, not the order of the taps', () => {
    expect(toggleMember([4], 1, days)).toEqual([1, 4])
  })
  it('removes a selected value', () => {
    expect(toggleMember([1, 4], 1, days)).toEqual([4])
  })
  it('keeps the last value when min is 1 and lets it go when min is 0', () => {
    expect(toggleMember([2], 2, days, 1)).toEqual([2])
    expect(toggleMember([2], 2, days, 0)).toEqual([])
  })
  it('ignores a value outside the universe', () => {
    expect(toggleMember([1], 9, days)).toEqual([1])
  })
})
