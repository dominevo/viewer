import { describe, expect, it } from 'vitest'
import { MOTION_WINDOW_MS, stabilizeMotionMembers } from '../wall-motion-members.js'

const known = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
const NOW = 10 * MOTION_WINDOW_MS
const rec = (pairs: ReadonlyArray<readonly [number, number]>): ReadonlyMap<number, number> => new Map(pairs)
const ago = (ms: number): number => NOW - ms

describe('stabilizeMotionMembers', () => {
  it('opens with every camera that moved in the window, newest first, with no count cap', () => {
    const many = [...known].map((id): readonly [number, number] => [id, ago(1000 + id)])
    expect(stabilizeMotionMembers([], rec(many), known, NOW)).toHaveLength(known.size)
    expect(stabilizeMotionMembers([], rec([[1, ago(30)], [2, ago(10)], [3, ago(20)]]), known, NOW)).toEqual([2, 3, 1])
  })

  it('a camera whose motion is older than the window is not a member', () => {
    expect(stabilizeMotionMembers([], rec([[1, ago(MOTION_WINDOW_MS + 1)], [2, ago(MOTION_WINDOW_MS)]]), known, NOW)).toEqual([2])
  })

  it('keeps members and their order when a member moves again, and returns the same array', () => {
    const first = stabilizeMotionMembers([], rec([[1, ago(30)], [2, ago(10)], [3, ago(20)]]), known, NOW)
    const next = stabilizeMotionMembers(first, rec([[1, ago(1)], [2, ago(10)], [3, ago(20)]]), known, NOW)
    expect(next).toBe(first)
  })

  it('appends a newcomer at the end, existing tiles do not move', () => {
    expect(stabilizeMotionMembers([2, 3], rec([[2, ago(30)], [3, ago(20)], [4, ago(5)]]), known, NOW)).toEqual([2, 3, 4])
  })

  it('a member leaves when its last motion ages out, the rest keep their place', () => {
    const prev = [2, 3, 4]
    const later = NOW + MOTION_WINDOW_MS
    const recency = rec([[2, NOW - 10], [3, later - 20], [4, later - 5]])
    expect(stabilizeMotionMembers(prev, recency, known, later)).toEqual([3, 4])
  })

  it('a removed camera leaves the set', () => {
    expect(stabilizeMotionMembers([2, 99], rec([[2, ago(30)], [99, ago(1)], [3, ago(20)]]), known, NOW)).toEqual([2, 3])
  })
})
