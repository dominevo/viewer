import { describe, it, expect, vi } from 'vitest'
import { makePlaybackBridge } from '@dominevo/ui-library/playback'
import {
  DEFAULT_JOG_LEVEL_MS,
  JOG_LEVELS_MS,
  createJogSeekScope,
  jogBadgeFontSize,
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

  it('sizes the digit at 0.42x the bar glyph, never under 8 pt', () => {
    expect(jogBadgeFontSize(18)).toBe(8)
    expect(jogBadgeFontSize(40)).toBe(17)
    expect(jogBadgeFontSize(10)).toBe(8)
  })
})

describe('the jog seek scope', () => {
  it('exposes the press id only while the jog runs, even when it throws', () => {
    const scope = createJogSeekScope()
    expect(scope.current()).toBeUndefined()
    scope.run('s-1', () => expect(scope.current()).toBe('s-1'))
    expect(scope.current()).toBeUndefined()
    expect(() => scope.run('s-2', () => { throw new Error('x') })).toThrow('x')
    expect(scope.current()).toBeUndefined()
  })

  it('reaches the sink seek synchronously through the real bridge', () => {
    const scope = createJogSeekScope()
    const seen: Array<string | undefined> = []
    const sink = {
      scrubStart: vi.fn(),
      scrubTo: vi.fn(),
      scrubCommit: vi.fn(),
      seek: vi.fn((_epoch: number) => { seen.push(scope.current()) }),
      goLive: vi.fn(),
    }
    const bridge = makePlaybackBridge(sink, vi.fn(), { current: 0 })
    scope.run('press-7', () => bridge.seek(1_000_000, 'timeline'))
    bridge.seek(2_000_000, 'timeline')
    expect(seen).toEqual(['press-7', undefined])
  })
})
