/**
 * The shell rail is ICON-ONLY, at one width, and the window it takes out is the
 * same number everywhere that sizes itself against it.
 */
import { describe, expect, it } from 'vitest'

import { SHELL_RAIL_WIDTH, shellRailFootprint } from '../shell-rail-metrics.js'

describe('shellRailFootprint', () => {
  it('is one width, whatever the window', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: 0 })).toBe(SHELL_RAIL_WIDTH)
  })

  it('is zero when the rail is not shown', () => {
    expect(shellRailFootprint({ visible: false, insetLeft: 24 })).toBe(0)
  })

  it('adds the safe-area inset the rail actually widens by', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: 24 })).toBe(SHELL_RAIL_WIDTH + 24)
  })

  it('ignores an inset that is not a usable number', () => {
    expect(shellRailFootprint({ visible: true, insetLeft: Number.NaN })).toBe(SHELL_RAIL_WIDTH)
    expect(shellRailFootprint({ visible: true, insetLeft: -8 })).toBe(SHELL_RAIL_WIDTH)
  })

  it('is narrow enough that no label could fit — the point of the change', () => {
    expect(SHELL_RAIL_WIDTH).toBeLessThanOrEqual(48)
  })
})
