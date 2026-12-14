/**
 * The shell rail is 72 pt collapsed (icon + label, the bottom bar's glyph and label sizes) and 260 pt
 * expanded, and the window it takes out is the same number everywhere that sizes itself against it.
 */
import { describe, expect, it } from 'vitest'

import { BOTTOM_NAV_ICON_SIZE, BOTTOM_NAV_LABEL_SIZE } from '../../navigation/bottom-nav-metrics.js'
import {
  SHELL_RAIL_EXPANDED_WIDTH,
  SHELL_RAIL_ICON_SIZE,
  SHELL_RAIL_LABEL_SIZE,
  SHELL_RAIL_WIDTH,
  shellRailFootprint,
  shellRailWidth,
} from '../shell-rail-metrics.js'

describe('shellRailFootprint', () => {
  it('is the collapsed width unless the rail is expanded', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: 0 })).toBe(72)
    expect(shellRailFootprint({ visible: true, insetLeft: 0, expanded: false })).toBe(SHELL_RAIL_WIDTH)
  })

  it('is the expanded width when expanded, pushing the content', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: 0, expanded: true })).toBe(SHELL_RAIL_EXPANDED_WIDTH)
    expect(SHELL_RAIL_EXPANDED_WIDTH).toBe(260)
  })

  it('is zero when the rail is not shown, expanded or not', () => {
    expect(shellRailFootprint({ visible: false, insetLeft: 24 })).toBe(0)
    expect(shellRailFootprint({ visible: false, insetLeft: 24, expanded: true })).toBe(0)
  })

  it('adds the safe-area inset the rail actually widens by', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: 24 })).toBe(SHELL_RAIL_WIDTH + 24)
    expect(shellRailFootprint({ visible: true, insetLeft: 24, expanded: true })).toBe(SHELL_RAIL_EXPANDED_WIDTH + 24)
  })

  it('ignores an inset that is not a usable number', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: Number.NaN })).toBe(SHELL_RAIL_WIDTH)
    expect(shellRailFootprint({ visible: true, insetLeft: -8, expanded: true })).toBe(SHELL_RAIL_EXPANDED_WIDTH)
  })

  it('draws the width the others subtract', () => {
    expect(shellRailWidth(true)).toBe(SHELL_RAIL_EXPANDED_WIDTH)
    expect(shellRailWidth(false)).toBe(SHELL_RAIL_WIDTH)
    expect(shellRailWidth(undefined)).toBe(SHELL_RAIL_WIDTH)
  })
})

describe('the rail is the bottom bar family', () => {
  it('reads the bottom bar glyph and label sizes, never its own', () => {
    expect(SHELL_RAIL_ICON_SIZE).toBe(BOTTOM_NAV_ICON_SIZE)
    expect(SHELL_RAIL_LABEL_SIZE).toBe(BOTTOM_NAV_LABEL_SIZE)
  })
})
