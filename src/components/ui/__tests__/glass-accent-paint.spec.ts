/**
 * @vitest-environment jsdom
 *
 * The one accent member of a glass group (the playback bar's LIVE word) is a wash of its colour
 * over the glass with the colour as ink — never a solid disc (planning#1337).
 */
import { describe, expect, it, vi } from 'vitest'

import { GLASS_ACCENT_ALPHA, glassAccentPaint } from '../GlassActionBar.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

describe('glassAccentPaint', () => {
  it('washes the accent translucently and inks with the accent itself', () => {
    const paint = glassAccentPaint('#ff0000')
    expect(paint.ink).toBe('#ff0000')
    expect(paint.wash).toBe(`rgba(255, 0, 0, ${GLASS_ACCENT_ALPHA})`)
  })

  it('leaves a non-hex colour as it is rather than guessing a wash', () => {
    expect(glassAccentPaint('transparent').wash).toBe('transparent')
  })
})
