import { describe, expect, it } from 'vitest'
import { heldAsPosters, reconcileLive, swapLive, wallLiveBudget } from '../wall-stream-budget.js'

describe('wallLiveBudget', () => {
  it('is 6 on a phone, 9 on a tablet and 12 on a desktop', () => {
    expect([390, 600, 1023, 1024, 1440].map(wallLiveBudget)).toEqual([6, 9, 9, 12, 12])
  })
})

describe('reconcileLive', () => {
  const wall = [1, 2, 3, 4, 5, 6, 7, 8]
  it('opens with the first `budget` tiles live, the rest posters', () => {
    const live = reconcileLive([], wall, 3)
    expect(live).toEqual([1, 2, 3])
    expect([...heldAsPosters(wall, live)]).toEqual([4, 5, 6, 7, 8])
  })
  it('keeps what plays when the wall changes, drops the departed, fills free slots', () => {
    expect(reconcileLive([5, 2, 9], [1, 2, 3, 5], 3)).toEqual([5, 2, 1])
  })
  it('a wall within the budget has no posters', () => {
    const live = reconcileLive([], [1, 2], 6)
    expect(heldAsPosters([1, 2], live).size).toBe(0)
  })
})

describe('swapLive', () => {
  it('a tapped poster takes the slot of the tile live the longest', () => {
    expect(swapLive([1, 2, 3], 7, 3)).toEqual([2, 3, 7])
  })
  it('a tile already live is left alone', () => {
    expect(swapLive([1, 2, 3], 2, 3)).toEqual([1, 2, 3])
  })
  it('never exceeds the budget, however many swaps', () => {
    let live: readonly number[] = [1, 2, 3]
    for (const id of [4, 5, 6, 7, 1]) live = swapLive(live, id, 3)
    expect(live).toEqual([6, 7, 1])
  })
})
