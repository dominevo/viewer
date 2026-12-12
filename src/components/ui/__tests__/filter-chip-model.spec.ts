import { describe, expect, it } from 'vitest'
import { chipAccessibilityState } from '../filter-chip-model.js'

describe('chipAccessibilityState', () => {
  it('a tab announces selected', () => {
    expect(chipAccessibilityState('tab', false, false, true)).toEqual({ disabled: false, selected: true })
  })

  it('a toggle button announces selected', () => {
    expect(chipAccessibilityState('button', false, false, false)).toEqual({ disabled: false, selected: false })
    expect(chipAccessibilityState('button', false, true, true)).toEqual({ disabled: true, selected: true })
  })

  it('a chip that only opens a menu has no selected key at all', () => {
    const state = chipAccessibilityState('button', true, false, true)
    expect(state).toEqual({ disabled: false })
    expect('selected' in state).toBe(false)
  })
})
