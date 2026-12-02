import { describe, it, expect } from 'vitest'
import { THEME } from '../../src/theme/tokens'
import { OCCUPANCY_CHIP_ROLES, OCCUPANCY_CHIP_ALPHA, occupancyChips, MAX_OCCUPANCY_CHIPS, OCCUPANCY_CHIP_METRICS } from '../occupancy-chips'
import { SPACING, RADIUS } from '../../src/theme/tokens'

const cls = (n: number) => Array.from({ length: n }, (_, i) => ({ className: `c${i}`, count: 9 - i }))

describe('occupancyChips', () => {
  it('draws nothing with no occupancy and nothing parked', () => {
    expect(occupancyChips([], 0)).toEqual([])
  })
  it('caps class chips, states the overflow, then the parked set', () => {
    const chips = occupancyChips(cls(MAX_OCCUPANCY_CHIPS + 2), 3)
    expect(chips.map((c) => c.kind)).toEqual(['class', 'class', 'class', 'class', 'extra', 'parked'])
    expect(chips[4]).toEqual({ kind: 'extra', count: 2 })
    expect(chips[5]).toEqual({ kind: 'parked', count: 3 })
  })
  it('an answered empty scene states P 0; an unanswered one stays empty', () => {
    expect(occupancyChips([], 0, true)).toEqual([{ kind: 'parked', count: 0 }])
    expect(occupancyChips([], 0, false)).toEqual([])
  })
  it('a parked-only scene is one parked chip', () => {
    expect(occupancyChips([], 2)).toEqual([{ kind: 'parked', count: 2 }])
  })
  it('keeps the metrics in step with the viewer tokens', () => {
    expect(OCCUPANCY_CHIP_METRICS.gap).toBe(SPACING.xs)
    expect(OCCUPANCY_CHIP_METRICS.paddingX).toBe(SPACING.sm)
    expect(OCCUPANCY_CHIP_METRICS.paddingY).toBe(SPACING.xs)
    expect(OCCUPANCY_CHIP_METRICS.radius).toBe(RADIUS.md)
  })
  it('pins the colour roles both renderers resolve, and they exist in every theme', () => {
    expect(OCCUPANCY_CHIP_ROLES).toEqual({
      background: 'background',
      count: 'foreground',
      extra: 'foregroundMuted',
      parked: 'stationary',
    })
    expect(OCCUPANCY_CHIP_ALPHA).toBe(0xcc / 0xff)
    for (const mode of ['dark', 'light'] as const) {
      for (const role of Object.values(OCCUPANCY_CHIP_ROLES)) {
        expect(typeof THEME[mode][role]).toBe('string')
      }
    }
  })
})
