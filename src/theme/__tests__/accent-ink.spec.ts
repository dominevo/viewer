/**
 * planning#1422: the filled accent is the brand amber in both themes, with a dark ink on it. Amber is a FILL: as a word,
 * a thin mark or a glyph on a light page it does not hold, so those take `accentInk`. The scan keeps `primaryFill` to
 * the backgrounds.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { accentInk, THEME, type ColorTokens } from '../tokens.js'

const SRC = join(__dirname, '..', '..')
/** WCAG AA for body-size text. */
const AA_TEXT = 4.5

function luminance(hex: string): number {
  const channel = (shift: number): number => {
    const c = ((Number.parseInt(hex.slice(1), 16) >> shift) & 255) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
}

function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

function sources(dir: string): readonly string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })
}

describe('the filled accent', () => {
  it('is the amber with a dark ink in both themes, and so is `primary`', () => {
    for (const mode of ['dark', 'light'] as const) {
      const colors = THEME[mode]
      expect([colors.primaryFill, colors.primaryOn]).toEqual([colors.primary, '#0c0a09'])
      expect(colors.primaryForeground).toBe(colors.primaryOn)
      expect(contrast(colors.primaryFill, colors.primaryOn)).toBeGreaterThanOrEqual(AA_TEXT)
    }
    expect(THEME.light.primaryFill).toBe('#e67e22')
  })
})

describe('accentInk', () => {
  it('is readable on every resting page surface, in both themes', () => {
    const surfaces: readonly (keyof ColorTokens)[] = ['background', 'backgroundElevated', 'surface']
    for (const mode of ['dark', 'light'] as const) {
      for (const surface of surfaces) {
        expect(contrast(accentInk(mode), THEME[mode][surface]), `${mode} ${surface}`).toBeGreaterThanOrEqual(AA_TEXT)
      }
    }
  })

  it('is a colour the palette already has', () => {
    for (const mode of ['dark', 'light'] as const) expect(Object.values(THEME[mode])).toContain(accentInk(mode))
  })
})

describe('primaryFill', () => {
  it('is only ever a background: never a word, a glyph or a thin mark', () => {
    const inked = sources(SRC).flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .filter((line) => line.includes('colors.primaryFill') && !/\b(backgroundColor|background|fill):[^,}]*colors\.primaryFill/.test(line))
        .map((line) => `${path.slice(SRC.length + 1)}: ${line.trim()}`),
    )
    expect(inked).toEqual([])
  })
})
