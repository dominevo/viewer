import { describe, expect, it } from 'vitest'

import { buttonPaint } from '../Button.js'
import { THEME } from '../../../theme/tokens.js'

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

    it(`a secondary button is outlined enabled or not (${mode})`, () => {
      expect(buttonPaint(colors, 'secondary', false).edge).toBe(colors.border)
      expect(buttonPaint(colors, 'secondary', true).edge).toBe(colors.border)
    })
  }
})
