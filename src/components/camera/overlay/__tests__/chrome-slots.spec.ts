import { describe, it, expect } from 'vitest'
import { reservedSlotsFor } from '../chrome-slots.js'
import { STACK_GAP } from '../overlay-stack.js'

describe('reservedSlotsFor: what the native chrome takes of a corner', () => {
  it('one group reserves its own size', () => {
    expect(reservedSlotsFor([{ anchor: 'bottom-left', width: 120, height: 44 }])).toEqual({
      'bottom-left': { width: 120, height: 44 },
    })
  })
  it('groups sharing an anchor stack one above the other: heights add with the stack gap, width is the widest', () => {
    const slots = reservedSlotsFor([
      { anchor: 'bottom-left', width: 120, height: 44 },
      { anchor: 'bottom-left', width: 160, height: 100 },
    ])
    expect(slots['bottom-left']).toEqual({ width: 160, height: 144 + STACK_GAP })
  })
  it('an unmeasured or hidden group reserves nothing', () => {
    expect(reservedSlotsFor([{ anchor: 'bottom-right', width: 0, height: 0 }])).toEqual({})
  })
})
