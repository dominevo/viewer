/**
 * What a wall tile asks for (planning#1260): `auto` is the camera's LOW stream
 * until the tile is enlarged; a pinned tier is never touched.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  ENLARGED_MIN_SHORT_SIDE,
  SHRINK_BELOW_SHORT_SIDE,
  isProfileUnassignedError,
  nextEnlarged,
  wallTileStream,
  withLowFallback,
} from '../wall-tile-target'

describe('nextEnlarged', () => {
  it('a small ordinary cell is not enlarged', () => {
    expect(nextEnlarged(undefined, 320, 180, undefined)).toBe(false)
    expect(nextEnlarged(undefined, 320, 180, { cw: 1, ch: 1 })).toBe(false)
  })
  it('the short side enlarges at the bar exactly', () => {
    expect(nextEnlarged(false, 900, ENLARGED_MIN_SHORT_SIDE - 1, undefined)).toBe(false)
    expect(nextEnlarged(false, 900, ENLARGED_MIN_SHORT_SIDE, undefined)).toBe(true)
    expect(nextEnlarged(false, ENLARGED_MIN_SHORT_SIDE, 900, undefined)).toBe(true)
  })
  it('a spanned cell is enlarged whatever its pixels', () => {
    expect(nextEnlarged(undefined, 200, 112, { cw: 2, ch: 1 })).toBe(true)
    expect(nextEnlarged(false, 200, 112, { cw: 1, ch: 2 })).toBe(true)
    expect(nextEnlarged(undefined, undefined, undefined, { cw: 2, ch: 1 })).toBe(true)
  })
  it('an unmeasured cell is undecided, never a guess', () => {
    expect(nextEnlarged(undefined, undefined, undefined, undefined)).toBeUndefined()
    expect(nextEnlarged(true, undefined, undefined, undefined)).toBe(true)
  })
  it('hysteresis: dragging across the bar does not flap', () => {
    const mid = (ENLARGED_MIN_SHORT_SIDE + SHRINK_BELOW_SHORT_SIDE) / 2
    // Growing: stays small until the bar, then enlarged.
    expect(nextEnlarged(false, mid, mid, undefined)).toBe(false)
    // Shrinking from enlarged: stays enlarged inside the band, drops below it.
    expect(nextEnlarged(true, mid, mid, undefined)).toBe(true)
    expect(nextEnlarged(true, SHRINK_BELOW_SHORT_SIDE, 900, undefined)).toBe(true)
    expect(nextEnlarged(true, SHRINK_BELOW_SHORT_SIDE - 1, 900, undefined)).toBe(false)
  })
})

describe('wallTileStream', () => {
  it('auto on a small tile asks the low profile, not the adaptive ladder', () => {
    expect(wallTileStream('auto', false, false)).toEqual({
      target: { kind: 'profile', profile: 'low' },
      mode: 'auto-low',
    })
  })
  it('auto on an enlarged tile asks the adaptive ladder', () => {
    expect(wallTileStream('auto', true, false)).toEqual({
      target: { kind: 'adaptive' },
      mode: 'auto-adaptive',
    })
  })
  it('auto before the first measurement chooses nothing yet', () => {
    expect(wallTileStream('auto', undefined, false)).toBeNull()
  })
  it('auto on a camera with no low profile falls back to adaptive', () => {
    expect(wallTileStream('auto', false, true)?.target).toEqual({ kind: 'adaptive' })
  })
  it('a pinned tier is passed through, measured or not', () => {
    expect(wallTileStream('high', false, false)?.target).toEqual({ kind: 'profile', profile: 'high' })
    expect(wallTileStream('mid', undefined, true)?.target).toEqual({ kind: 'profile', profile: 'mid' })
  })
  it('the mode (the player key) differs only when the target does', () => {
    expect(wallTileStream('auto', false, false)?.mode).not.toBe(wallTileStream('auto', true, false)?.mode)
  })
})

describe('isProfileUnassignedError', () => {
  it('recognises the hub refusal of a profile no slot serves', () => {
    expect(
      isProfileUnassignedError(new Error('webrtc-session: profile "low" has no source assigned for device 4')),
    ).toBe(true)
  })
  it('ignores other failures', () => {
    expect(isProfileUnassignedError(new Error('network down'))).toBe(false)
  })
})

describe('withLowFallback', () => {
  const refusal = new Error('webrtc-session: profile "low" has no source assigned for device 4')
  const low = { kind: 'profile', profile: 'low' } as const
  const adaptive = { kind: 'adaptive' } as const

  it('an auto tile whose low offer is refused reports it once, then adaptive offers never report', async () => {
    const onLowMissing = vi.fn()
    const offer = vi.fn(async (target: { kind: string }) => {
      if (target.kind === 'profile') throw refusal
      return 'answer'
    })
    const wrapped = withLowFallback(offer, true, onLowMissing)
    await expect(wrapped(low)).rejects.toBe(refusal)
    expect(onLowMissing).toHaveBeenCalledTimes(1)
    // The tile has switched: the next offer is adaptive and succeeds, no report.
    await expect(wrapped(adaptive)).resolves.toBe('answer')
    expect(onLowMissing).toHaveBeenCalledTimes(1)
  })
  it('a pinned tile surfaces the refusal and reports nothing', async () => {
    const onLowMissing = vi.fn()
    const wrapped = withLowFallback(async () => { throw refusal }, false, onLowMissing)
    await expect(wrapped(low)).rejects.toBe(refusal)
    expect(onLowMissing).not.toHaveBeenCalled()
  })
  it('another failure is rethrown unreported', async () => {
    const onLowMissing = vi.fn()
    const boom = new Error('network down')
    const wrapped = withLowFallback(async () => { throw boom }, true, onLowMissing)
    await expect(wrapped(low)).rejects.toBe(boom)
    expect(onLowMissing).not.toHaveBeenCalled()
  })
})
