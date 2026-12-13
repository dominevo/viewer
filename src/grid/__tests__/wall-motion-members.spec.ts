import { describe, expect, it } from 'vitest'
import { stabilizeMotionMembers } from '../wall-motion-members.js'

const known = new Set([1, 2, 3, 4, 5, 6])
const rec = (pairs: ReadonlyArray<readonly [number, number]>): ReadonlyMap<number, number> => new Map(pairs)

describe('stabilizeMotionMembers', () => {
  it('opens ranked by recency, newest first, capped at the budget', () => {
    expect(stabilizeMotionMembers([], rec([[1, 10], [2, 30], [3, 20]]), known, 2)).toEqual([2, 3])
  })

  it('keeps members and their order when a member moves again', () => {
    const first = stabilizeMotionMembers([], rec([[1, 10], [2, 30], [3, 20]]), known, 3)
    const next = stabilizeMotionMembers(first, rec([[1, 99], [2, 30], [3, 20]]), known, 3)
    expect(next).toEqual(first)
  })

  it('adds a newcomer only into a free slot, at the end', () => {
    expect(stabilizeMotionMembers([2, 3], rec([[2, 30], [3, 20], [4, 40]]), known, 3)).toEqual([2, 3, 4])
  })

  it('a full set evicts the least recent member only when a newcomer arrives, in its slot', () => {
    const prev = [2, 3, 1]
    const recency = rec([[1, 10], [2, 30], [3, 20]])
    expect(stabilizeMotionMembers(prev, recency, known, 3)).toEqual(prev)
    expect(stabilizeMotionMembers(prev, rec([[1, 10], [2, 30], [3, 20], [4, 40]]), known, 3)).toEqual([2, 3, 4])
  })

  it('two newcomers replace the two least recent, the survivor keeps its place', () => {
    const recency = rec([[1, 10], [2, 30], [3, 20], [4, 50], [5, 40]])
    expect(stabilizeMotionMembers([1, 2, 3], recency, known, 3)).toEqual([4, 2, 5])
  })

  it('a removed camera leaves the set and frees its slot', () => {
    expect(stabilizeMotionMembers([2, 9], rec([[2, 30], [9, 99], [3, 20]]), known, 3)).toEqual([2, 3])
  })
})
