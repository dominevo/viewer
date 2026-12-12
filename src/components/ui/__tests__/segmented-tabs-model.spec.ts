import { describe, expect, it } from 'vitest'
import { shouldEmitTab, tabCountText, tabsScroll, type TabOption } from '../segmented-tabs-model.js'

const opts: TabOption[] = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', disabled: true }, { id: 'c', label: 'C' }]

describe('segmented tabs', () => {
  it('answers a press on another enabled tab only', () => {
    expect(shouldEmitTab(opts, 'a', 'c')).toBe(true)
    expect(shouldEmitTab(opts, 'a', 'a')).toBe(false)
    expect(shouldEmitTab(opts, 'a', 'b')).toBe(false)
    expect(shouldEmitTab(opts, 'a', 'zzz')).toBe(false)
  })

  it('shares the width for a few short labels and scrolls otherwise', () => {
    expect(tabsScroll(opts)).toBe(false)
    expect(tabsScroll(['1', '2', '3', '4', '5'].map((id) => ({ id, label: id })))).toBe(true)
    expect(tabsScroll([{ id: 'x', label: 'A very long first label' }, { id: 'y', label: 'And another long one' }])).toBe(true)
    expect(tabsScroll(opts, true)).toBe(true)
  })

  it('an unknown count draws nothing, a zero count draws 0', () => {
    expect(tabCountText(null)).toBeNull()
    expect(tabCountText(undefined)).toBeNull()
    expect(tabCountText(0)).toBe('0')
  })
})
