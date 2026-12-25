/**
 * The menus are DENSE GLASS (operator, 2026-12-25). Menus were made opaque on 2026-11-27 because the page showed through
 * and hurt reading, so the wash has to hold every ink a menu draws at 4.5:1 over the worst page there is: pure white
 * behind the dark theme, pure black behind the light one. Blur and saturation only average the page, so no picture is
 * worse than those two. Computed from the tokens: thinning the wash fails here, not on a phone.
 */
import { describe, expect, it } from 'vitest'

import { accentInk, dangerInk, GLASS, MENU, RADIUS, THEME, type ThemeMode } from '../tokens.js'

const AA_TEXT = 4.5
const MODES = ['dark', 'light'] as const
const WORST_PAGE: Record<ThemeMode, string> = { dark: '#ffffff', light: '#000000' }

type Rgb = readonly [number, number, number]

function rgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function over(color: Rgb, page: Rgb, alpha: number): Rgb {
  const mix = (i: 0 | 1 | 2): number => color[i] * alpha + page[i] * (1 - alpha)
  return [mix(0), mix(1), mix(2)]
}

function luminance(color: Rgb): number {
  const channel = (v: number): number => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * channel(color[0]) + 0.7152 * channel(color[1]) + 0.0722 * channel(color[2])
}

function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** What is under the text: the menu wash over the worst page of the theme. */
function card(mode: ThemeMode, alpha: number = GLASS.menu.alpha[mode]): Rgb {
  return over(rgb(THEME[mode][GLASS.menu.tone]), rgb(WORST_PAGE[mode]), alpha)
}

describe('the menu wash', () => {
  for (const mode of MODES) {
    const inks = {
      label: THEME[mode].foreground,
      description: THEME[mode].foregroundMuted,
      selected: accentInk(mode),
      destructive: dangerInk(mode),
    }
    for (const [name, ink] of Object.entries(inks)) {
      it(`${mode}: the ${name} ink holds ${String(AA_TEXT)}:1 over the worst page`, () => {
        expect(contrast(rgb(ink), card(mode))).toBeGreaterThanOrEqual(AA_TEXT)
      })
    }

    it(`${mode}: a label on the pressed row still holds it`, () => {
      const pressed = over(rgb(THEME[mode].foreground), card(mode), MENU.highlightAlpha[mode])
      expect(contrast(rgb(THEME[mode].foreground), pressed)).toBeGreaterThanOrEqual(AA_TEXT)
    })

    it(`${mode}: it is glass, not a solid; without blur (Android) it is nearly opaque`, () => {
      expect(GLASS.menu.alpha[mode]).toBeLessThan(0.92)
      expect(GLASS.menu.solidAlpha).toBeGreaterThanOrEqual(0.95)
      expect(GLASS.menu.solidAlpha).toBeLessThan(1)
    })
  }

  it('the row highlight is concentric with the card', () => {
    expect(MENU.rowRadius).toBe(MENU.radius - MENU.inset)
    expect(MENU.radius).toBeGreaterThan(RADIUS.xl)
  })
})
