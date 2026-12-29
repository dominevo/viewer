import { describe, expect, it } from 'vitest'
import { SKY, accentInk } from '../../src/theme/tokens'
// @ts-expect-error plain .mjs script
import { TOKENS, drift, expectedSource, readMode, readPalettes, readSky } from '../generate-native-palette.mjs'

describe('the native palette generator', () => {
  it('reads the opaque tokens of both modes from tokens.ts', () => {
    const palettes = readPalettes()
    expect(palettes.dark.get('background')).toBe('#0c0a09')
    expect(palettes.light.get('primary')).toBe('#e67e22')
    for (const token of TOKENS) expect(palettes.dark.has(token) && palettes.light.has(token)).toBe(true)
  })

  it('carries foregroundSubtle, the ring of a muted or dashed watch glyph (planning#1382)', () => {
    expect(TOKENS).toContain('foregroundSubtle')
    const palettes = readPalettes()
    expect(palettes.dark.get('foregroundSubtle')).toBe('#78716c')
    expect(expectedSource(palettes)).toContain('public let foregroundSubtle: PaletteColor')
    expect(expectedSource(palettes)).toContain('foregroundSubtle: PaletteColor(0x78716c)')
  })

  it('carries the heat ink and its fill pair in both modes (planning#1422)', () => {
    const palettes = readPalettes()
    const triple = (mode: 'dark' | 'light'): string[] => ['heat', 'heatFill', 'heatOn'].map((token) => palettes[mode].get(token))
    expect(triple('dark')).toEqual(['#f06ac0', '#f06ac0', '#0c0a09'])
    expect(triple('light')).toEqual(['#c01a78', '#c01a78', '#ffffff'])
    for (const token of ['heat', 'heatFill', 'heatOn']) expect(expectedSource(palettes)).toContain(`public let ${token}: PaletteColor`)
  })

  it('carries ONE amber pair, for a button and for a lit device (planning#1422)', () => {
    const palettes = readPalettes()
    const values = (mode: 'dark' | 'light'): string[] => ['primaryFill', 'primaryOn'].map((token) => palettes[mode].get(token))
    expect(values('dark')).toEqual(['#f59e42', '#0c0a09'])
    expect(values('light')).toEqual(['#e67e22', '#0c0a09'])
    expect(expectedSource(palettes)).not.toContain('primaryTone')
  })

  it('carries the accent ink as the app computes it, not the amber fill (planning#1499)', () => {
    const palettes = readPalettes()
    for (const mode of ['dark', 'light'] as const) expect(palettes[mode].get('accentInk')).toBe(accentInk(mode))
    expect(expectedSource(palettes)).toContain('public let accentInk: PaletteColor')
  })

  it('carries every colour of the sky, once for both modes (planning#1728)', () => {
    expect(Object.fromEntries(readSky())).toEqual(SKY)
    const source = expectedSource()
    for (const [name, hex] of Object.entries(SKY)) expect(source).toContain(`public static let ${name} = PaletteColor(0x${hex.slice(1)})`)
  })

  it('refuses a token that is missing or not an opaque #rrggbb', () => {
    const source = "const dark: ColorTokens = {\n  background: '#0c0a09',\n  scrim: '#00000099',\n}\nconst light: ColorTokens = {\n}\n"
    expect([...readMode(source, 'dark').keys()]).toEqual(['background'])
    expect(() => readPalettes(source)).toThrow(/no opaque/)
  })

  it('writes a token change into the Swift source, so a stale file is drift', () => {
    const palettes = readPalettes()
    const changed = { dark: new Map(palettes.dark), light: palettes.light }
    changed.dark.set('success', '#123456')
    expect(expectedSource(changed)).toContain('success: PaletteColor(0x123456)')
    expect(expectedSource(changed)).not.toBe(expectedSource(palettes))
    expect(drift(expectedSource(changed))).toBe('stale')
  })

  it('is in sync with the committed file', () => {
    expect(drift()).toBeNull()
  })
})
