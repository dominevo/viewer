import { describe, expect, it } from 'vitest'

import { buttonPaint } from '../Button.js'
import { THEME } from '../../../theme/tokens.js'

/** WCAG relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  const channel = (shift: number): number => {
    const c = ((Number.parseInt(hex.slice(1), 16) >> shift) & 255) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** WCAG AA for body-size text; a button label is 15 pt medium, not "large". */
const AA_TEXT = 4.5

describe('buttonPaint', () => {
  for (const mode of ['dark', 'light'] as const) {
    const colors = THEME[mode]
    it(`a disabled filled button keeps a subtle edge on a hover-fill card (${mode})`, () => {
      for (const kind of ['primary', 'danger'] as const) {
        const paint = buttonPaint(colors, kind, true)
        expect(paint.fill).toBe(colors.surfaceHover)
        expect(paint.edge).toBe(colors.borderSubtle)
        expect(paint.ink).toBe(colors.foregroundDisabled)
      }
    })

    it(`an enabled filled button has no edge (${mode})`, () => {
      expect(buttonPaint(colors, 'primary', false).edge).toBeUndefined()
      expect(buttonPaint(colors, 'danger', false).edge).toBeUndefined()
    })

    it(`an enabled primary button is the filled-accent pair, readable at AA (${mode})`, () => {
      const paint = buttonPaint(colors, 'primary', false)
      expect(paint.fill).toBe(colors.primaryFill)
      expect(paint.ink).toBe(colors.primaryOn)
      expect(contrast(paint.ink, colors.primaryFill)).toBeGreaterThanOrEqual(AA_TEXT)
    })

    it(`a secondary button is outlined enabled or not (${mode})`, () => {
      expect(buttonPaint(colors, 'secondary', false).edge).toBe(colors.border)
      expect(buttonPaint(colors, 'secondary', true).edge).toBe(colors.border)
    })
  }

  it('the dark primary button is painted exactly as before the filled pair (planning#1511)', () => {
    const paint = buttonPaint(THEME.dark, 'primary', false)
    expect(paint.fill).toBe(THEME.dark.primary)
    expect(paint.ink).toBe(THEME.dark.primaryForeground)
  })
})
