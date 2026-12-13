import { describe, expect, it } from 'vitest'
import { shouldEmitTab, tabCountText, tabNeedPx, tabsFit, tabsScroll, tabsScrollAt, tabsShowIcons, type TabOption } from '../segmented-tabs-model.js'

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

describe('tabsShowIcons', () => {
  const four: TabOption[] = ['Overview', 'Settings', 'Devices', 'Logs'].map((label) => ({ id: label, label, icon: 'server' }))
  it('drops every icon on a phone and keeps them when wide', () => {
    expect(tabsShowIcons(four, 358, false)).toBe(false)
    expect(tabsShowIcons(four, 900, false)).toBe(true)
  })
  it('draws none before the first measure, and none without icons; scrolling always fits', () => {
    expect(tabsShowIcons(four, null, false)).toBe(false)
    expect(tabsShowIcons([{ id: 'a', label: 'A' }], 900, false)).toBe(false)
    expect(tabsShowIcons(four, 100, true)).toBe(true)
  })
})

describe('proportional shares', () => {
  const ovl: TabOption[] = ['Overview', 'Logs', 'Events', 'State'].map((label) => ({ id: label, label }))
  it('Overview / Logs / Events / State fit at 358px without truncation or scrolling', () => {
    expect(tabsScroll(ovl)).toBe(false)
    expect(tabsFit(ovl, 358, false)).toBe(true)
    expect(tabsScrollAt(ovl, 358)).toBe(false)
    // the old equal share (~86px) was below the widest tab's need
    expect(tabNeedPx(ovl[0]!, false)).toBeGreaterThan((358 - 6 - 3 * 2) / 4)
  })
  it('scrolls instead of truncating when even proportional shares cannot fit', () => {
    expect(tabsScrollAt(ovl, 250)).toBe(true)
    expect(tabsScrollAt(ovl, null)).toBe(false)
    expect(tabsScrollAt(ovl, 250, false)).toBe(false)
  })
  it('counts and icons widen only the tab that carries them', () => {
    const withCount = { id: 'e', label: 'Events', count: 12 }
    expect(tabNeedPx(withCount, false)).toBeGreaterThan(tabNeedPx({ id: 'e', label: 'Events' }, false))
    expect(tabNeedPx({ id: 'e', label: 'Events', icon: 'server' }, true)).toBeGreaterThan(tabNeedPx({ id: 'e', label: 'Events' }, true))
  })
})
