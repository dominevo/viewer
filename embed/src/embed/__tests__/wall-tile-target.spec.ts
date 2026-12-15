/**
 * What a wall tile asks for (planning#1260): `auto` is the camera's LOW stream
 * until the tile is enlarged; a pinned tier is never touched.
 */
import { describe, expect, it } from 'vitest'
import {
  ENLARGED_MIN_SHORT_SIDE,
  isProfileUnassignedError,
  isTileEnlarged,
  wallTileStream,
} from '../wall-tile-target'

describe('isTileEnlarged', () => {
  it('a small ordinary cell is not enlarged', () => {
    expect(isTileEnlarged(320, 180, undefined)).toBe(false)
    expect(isTileEnlarged(320, 180, { cw: 1, ch: 1 })).toBe(false)
  })
  it('the short side decides, at the bar exactly', () => {
    expect(isTileEnlarged(900, ENLARGED_MIN_SHORT_SIDE - 1, undefined)).toBe(false)
    expect(isTileEnlarged(900, ENLARGED_MIN_SHORT_SIDE, undefined)).toBe(true)
    expect(isTileEnlarged(ENLARGED_MIN_SHORT_SIDE, 900, undefined)).toBe(true)
  })
  it('a spanned cell is enlarged whatever its pixels', () => {
    expect(isTileEnlarged(200, 112, { cw: 2, ch: 1 })).toBe(true)
    expect(isTileEnlarged(200, 112, { cw: 1, ch: 2 })).toBe(true)
  })
  it('an unmeasured cell is not enlarged', () => {
    expect(isTileEnlarged(undefined, undefined, undefined)).toBe(false)
  })
  it('a resize that stays on one side of the bar keeps the verdict', () => {
    const verdicts = [300, 340, 400, 470].map((w) => isTileEnlarged(w, w * 0.5625, undefined))
    expect(new Set(verdicts).size).toBe(1)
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
  it('auto on a camera with no low profile falls back to adaptive', () => {
    expect(wallTileStream('auto', false, true).target).toEqual({ kind: 'adaptive' })
  })
  it('a pinned tier is passed through, enlarged or not', () => {
    expect(wallTileStream('high', false, false).target).toEqual({ kind: 'profile', profile: 'high' })
    expect(wallTileStream('mid', true, true).target).toEqual({ kind: 'profile', profile: 'mid' })
  })
  it('the mode (the player key) differs only when the target does', () => {
    expect(wallTileStream('auto', false, false).mode).not.toBe(wallTileStream('auto', true, false).mode)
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
