import { describe, expect, it } from 'vitest'
import { dropIndexFor, shiftFor, slotStride } from '../rail-reorder.js'

const SLOTS = [0, 56, 112, 168].map((y) => ({ y, height: 48 }))

describe('dropIndexFor', () => {
  it('stays put for a small move', () => expect(dropIndexFor(SLOTS, 1, 10)).toBe(1))
  it('goes down past the next centre', () => expect(dropIndexFor(SLOTS, 0, 70)).toBe(1))
  it('goes to the last slot', () => expect(dropIndexFor(SLOTS, 0, 500)).toBe(3))
  it('goes up to the first slot', () => expect(dropIndexFor(SLOTS, 3, -500)).toBe(0))
  it('an unknown index stays', () => expect(dropIndexFor(SLOTS, 9, 50)).toBe(9))
})

describe('slotStride', () => {
  it('is the distance between two slots, gap included', () => expect(slotStride(SLOTS)).toBe(56))
  it('a lone slot is its own height', () => expect(slotStride([{ y: 0, height: 48 }])).toBe(48))
})

describe('shiftFor', () => {
  it('moving down, the entries passed step up and the rest stay', () => {
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 0, 2, 56))).toEqual([0, -56, -56, 0])
  })
  it('moving up, the entries passed step down and the rest stay', () => {
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 3, 1, 56))).toEqual([0, 56, 56, 0])
  })
  it('over its own slot nothing moves', () => {
    expect([0, 1, 2, 3].map((i) => shiftFor(i, 1, 1, 56))).toEqual([0, 0, 0, 0])
  })
})
