import { describe, expect, it } from 'vitest'

import { CALENDAR_PALETTE, nearestSlot, type CalendarPaletteSlot } from '../../calendar/calendar-palette.js'
import { THEME } from '../../theme/tokens.js'

// `KIT_THEME` is the viewer's `THEME` (the contract spec pins the re-export); viewer-kit itself cannot load under node.
const KIT_THEME = THEME

describe('KIT_THEME', () => {
  it('carries both themes, which differ', () => {
    expect(KIT_THEME.dark.primary).not.toBe(KIT_THEME.light.primary)
  })

  it('an automatic colour measured on the dark palette is the one the built-in calendar picks, in any theme', () => {
    const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const nearestIn = (hex: string, colors: Readonly<Record<CalendarPaletteSlot, string>>): string => {
      const target = channels(hex)
      let best: CalendarPaletteSlot = CALENDAR_PALETTE[0]
      let bestDistance = Number.POSITIVE_INFINITY
      for (const slot of CALENDAR_PALETTE) {
        const c = channels(colors[slot])
        const distance = c.reduce((sum, v, i) => sum + (v - (target[i] ?? 0)) ** 2, 0)
        if (distance < bestDistance) { best = slot; bestDistance = distance }
      }
      return best
    }
    const sample = ['#22aa66', '#d94a4a', '#3b82f6', '#e0a030', '#8e44ad']
    for (const hex of sample) expect(nearestIn(hex, KIT_THEME.dark)).toBe(nearestSlot(hex))
    // The light palette answers differently for at least one sample: that is the gap this export closes.
    expect(sample.some((hex) => nearestIn(hex, KIT_THEME.light) !== nearestSlot(hex))).toBe(true)
  })
})
