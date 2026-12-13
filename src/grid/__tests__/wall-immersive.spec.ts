import { describe, expect, it } from 'vitest'
import { wallIsImmersive } from '../wall-immersive'

const base = { isWeb: false, fullscreen: false }

describe('wallIsImmersive', () => {
  it('is on for a phone in landscape', () => {
    expect(wallIsImmersive({ ...base, width: 844, height: 390, screenMinSide: 390 })).toBe(true)
  })
  it('is off for a phone in portrait: header and tab bar stay', () => {
    expect(wallIsImmersive({ ...base, width: 390, height: 844, screenMinSide: 390 })).toBe(false)
  })
  it('is off for a tablet in landscape and a desktop window', () => {
    expect(wallIsImmersive({ ...base, width: 1194, height: 834, screenMinSide: 834 })).toBe(false)
    expect(wallIsImmersive({ ...base, width: 1440, height: 900, screenMinSide: 900, isWeb: true })).toBe(false)
  })
  it('is on whenever the operator chose full screen', () => {
    expect(wallIsImmersive({ ...base, fullscreen: true, width: 1194, height: 834, screenMinSide: 834 })).toBe(true)
  })
})
