import { describe, it, expect } from 'vitest'
import { THEME, TYPOGRAPHY } from '../tokens.js'

describe('dominevo theme tokens', () => {
  it('exposes dark and light modes with the dominevo Warm Amber/Stone palette', () => {
    expect(THEME.dark.background).toBe('#0c0a09')
    expect(THEME.dark.primary).toBe('#f59e42')
    expect(THEME.light.background).toBe('#fafaf9')
    expect(THEME.light.primary).toBe('#e67e22')
  })

  it('defines the same token keys in both modes (parity)', () => {
    const darkKeys = Object.keys(THEME.dark).sort()
    const lightKeys = Object.keys(THEME.light).sort()
    expect(lightKeys).toEqual(darkKeys)
  })

  it('carries the modal scrim, the web theme\'s value in each mode', () => {
    expect(THEME.dark.scrim).toBe('#00000099')
    expect(THEME.light.scrim).toBe('#00000066')
  })

  it('keeps the live-edge accent as a theme token, and kind lanes on the hub palette', () => {
    expect(THEME.dark.live).toMatch(/^#[0-9a-f]{6}$/)
    expect(THEME.light.live).toMatch(/^#[0-9a-f]{6}$/)
    expect('laneMotion' in THEME.dark).toBe(false)
    expect('laneAudio' in THEME.dark).toBe(false)
    expect('laneMotion' in THEME.light).toBe(false)
    expect('laneAudio' in THEME.light).toBe(false)
  })

  it('has the larger type steps, and the three generic category colours in both themes', () => {
    expect(TYPOGRAPHY.size.xl).toBe(20)
    expect(TYPOGRAPHY.size.xxl).toBe(26)
    expect(TYPOGRAPHY.size.xxxl).toBe(30)
    expect(TYPOGRAPHY.size.lg).toBe(16)
    expect([THEME.dark.categoryA, THEME.dark.categoryB, THEME.dark.categoryC]).toEqual(['#60a5fa', '#e879f9', '#d6d3d1'])
    expect([THEME.light.categoryA, THEME.light.categoryB, THEME.light.categoryC]).toEqual(['#2563eb', '#a21caf', '#57534e'])
  })
})
