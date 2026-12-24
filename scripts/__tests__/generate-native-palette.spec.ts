import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script
import { TOKENS, drift, expectedSource, readMode, readPalettes } from '../generate-native-palette.mjs'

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
    expect(triple('dark')).toEqual(['#ef6a4a', '#ef6a4a', '#0c0a09'])
    expect(triple('light')).toEqual(['#c93a17', '#c93a17', '#ffffff'])
    for (const token of ['heat', 'heatFill', 'heatOn']) expect(expectedSource(palettes)).toContain(`public let ${token}: PaletteColor`)
  })

  it('carries the pair of a lit device in the primary tone, apart from the button pair (planning#1422)', () => {
    const palettes = readPalettes()
    const values = (mode: 'dark' | 'light'): string[] =>
      ['primaryToneFill', 'primaryToneOn', 'primaryFill', 'primaryOn'].map((token) => palettes[mode].get(token))
    expect(values('dark')).toEqual(['#f59e42', '#0c0a09', '#f59e42', '#0c0a09'])
    expect(values('light')).toEqual(['#e67e22', '#0c0a09', '#c2410c', '#ffffff'])
    for (const token of ['primaryToneFill', 'primaryToneOn']) expect(expectedSource(palettes)).toContain(`public let ${token}: PaletteColor`)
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
