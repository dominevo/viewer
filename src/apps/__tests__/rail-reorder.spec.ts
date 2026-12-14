import { describe, expect, it } from 'vitest'
import { dropIndexFor, indicatorY } from '../rail-reorder.js'

const SLOTS = [0, 56, 112, 168].map((y) => ({ y, height: 48 }))

describe('dropIndexFor', () => {
  it('stays put for a small move', () => expect(dropIndexFor(SLOTS, 1, 10)).toBe(1))
  it('goes down past the next centre', () => expect(dropIndexFor(SLOTS, 0, 70)).toBe(1))
  it('goes to the last slot', () => expect(dropIndexFor(SLOTS, 0, 500)).toBe(3))
  it('goes up to the first slot', () => expect(dropIndexFor(SLOTS, 3, -500)).toBe(0))
  it('an unknown index stays', () => expect(dropIndexFor(SLOTS, 9, 50)).toBe(9))
})

describe('indicatorY', () => {
  it('none when the target is the origin', () => expect(indicatorY(SLOTS, 1, 1)).toBeNull())
  it('below the target when moving down', () => expect(indicatorY(SLOTS, 0, 2)).toBe(160))
  it('above the target when moving up', () => expect(indicatorY(SLOTS, 3, 1)).toBe(56))
})
