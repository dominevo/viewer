import { describe, expect, it } from 'vitest'

import { advanceSlot, EMPTY_SLOT, KEPT_FRAME_TTL_MS, releaseSlot } from '../kept-frame-model.js'

describe('kept frame slot', () => {
  it('keeps the app that was left when it opted in, and not one that did not', () => {
    const onA = advanceSlot(EMPTY_SLOT, 'a', ['a'], false)
    expect(advanceSlot(onA, null, ['a'], false).kept).toBe('a')
    expect(advanceSlot(onA, null, [], false).kept).toBeNull()
  })

  it('is one slot: another opted-in app taking it releases the previous one', () => {
    const toB = advanceSlot(advanceSlot(EMPTY_SLOT, 'a', ['a', 'b'], false), 'b', ['a', 'b'], false)
    expect(toB.kept).toBe('a')
    const toC = advanceSlot(toB, 'c', ['a', 'b'], false)
    expect(toC.kept).toBe('b')
  })

  it('shows a kept frame again without a remount, and keeps the one just left', () => {
    const toB = advanceSlot(advanceSlot(EMPTY_SLOT, 'a', ['a', 'b'], false), 'b', ['a', 'b'], false)
    const back = advanceSlot(toB, 'a', ['a', 'b'], false)
    expect(back.kept).toBe('b')
    expect(back.epoch).toBe(0)
  })

  it('keeps an earlier frame across an app that did not opt in', () => {
    const left = advanceSlot(advanceSlot(EMPTY_SLOT, 'a', ['a'], false), 'web', ['a'], false)
    expect(advanceSlot(left, null, ['a'], false).kept).toBe('a')
  })

  it('opens a kept app fresh (a new epoch) when it is entered on a path of its own', () => {
    const left = advanceSlot(advanceSlot(EMPTY_SLOT, 'a', ['a'], false), null, ['a'], false)
    const entered = advanceSlot(left, 'a', ['a'], true)
    expect(entered.kept).toBeNull()
    expect(entered.epoch).toBe(1)
  })

  it('releases, and states the bound as ten minutes', () => {
    const left = advanceSlot(advanceSlot(EMPTY_SLOT, 'a', ['a'], false), null, ['a'], false)
    expect(releaseSlot(left).kept).toBeNull()
    expect(releaseSlot(EMPTY_SLOT)).toBe(EMPTY_SLOT)
    expect(KEPT_FRAME_TTL_MS).toBe(600_000)
  })
})
