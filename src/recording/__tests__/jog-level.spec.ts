import { describe, it, expect } from 'vitest'
import {
  DEFAULT_JOG_LEVEL_MS,
  JOG_LEVELS_MS,
  jogLevelBadge,
  jogTargetBy,
  parseJogLevel,
} from '../jog-level.js'

describe('the jog level', () => {
  it('is one of 1 s, 5 s, 10 s, 30 s, 1 min, and defaults to 10 s', () => {
    expect(JOG_LEVELS_MS).toEqual([1000, 5000, 10000, 30000, 60000])
    expect(DEFAULT_JOG_LEVEL_MS).toBe(10_000)
  })

  it.each(JOG_LEVELS_MS)('maps %i ms to a target, forward and back', (level) => {
    expect(jogTargetBy(1_000_000, 1, level)).toBe(1_000_000 + level)
    expect(jogTargetBy(1_000_000, -1, level)).toBe(1_000_000 - level)
  })

  it('has no target without a base', () => {
    expect(jogTargetBy(null, 1, 5000)).toBeNull()
  })

  it('reads a stored value as a level, and anything else as the default', () => {
    expect(parseJogLevel(30000)).toBe(30000)
    expect(parseJogLevel(7000)).toBe(DEFAULT_JOG_LEVEL_MS)
    expect(parseJogLevel(Number('x'))).toBe(DEFAULT_JOG_LEVEL_MS)
    expect(parseJogLevel(null)).toBe(DEFAULT_JOG_LEVEL_MS)
  })

  it('draws "1", "5", "10", "30" and "1m" on the icon', () => {
    expect(JOG_LEVELS_MS.map(jogLevelBadge)).toEqual(['1', '5', '10', '30', '1m'])
  })
})
