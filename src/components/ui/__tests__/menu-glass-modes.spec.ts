/**
 * @vitest-environment jsdom
 *
 * The menu glass on every fallback (operator, 2026-12-25). The wash is a layer of its own on all of them: the native
 * glass is nearly clear over a picture grid and may not be drawn at all under a parent that fades in, so what holds the
 * text is never the system's glass.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { View } from 'react-native'

import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { GLASS, THEME, withAlpha } from '../../../theme/tokens.js'
import type { GlassMode } from '../glass-mode.js'
import { GlassPanel } from '../GlassPanel.js'

const state = vi.hoisted(() => ({ mode: 'glass' as string, reduced: false }))
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../use-reduce-transparency.js', () => ({ useReduceTransparency: () => state.reduced }))
vi.mock('../glass-mode.js', () => ({
  hasNativeGlass: () => true,
  loadGlassView: () => (props: { children?: React.ReactNode }) =>
    React.createElement(View, { testID: 'native-glass' }, props.children),
  loadGlassContainer: () => null,
  resolveGlassMode: () => state.mode,
}))

afterEach(() => {
  cleanup()
  state.reduced = false
  setTestPlatform('ios')
})

const dark = THEME.dark
const plain = (color: string): string => color.replace(/\s/g, '')

function washOf(mode: GlassMode, reduced = false): string {
  state.mode = mode
  state.reduced = reduced
  render(
    React.createElement(ThemeProvider, { initialPreference: 'dark', children: React.createElement(GlassPanel, { testID: 'panel' }) }),
  )
  return plain(getComputedStyle(screen.getByTestId('menu-glass-wash')).backgroundColor)
}

describe('the menu glass, mode by mode', () => {
  const dense = plain(withAlpha(dark[GLASS.menu.tone], GLASS.menu.alpha.dark))

  it('native glass: the wash is inside it, at full density', () => {
    expect(washOf('glass')).toBe(dense)
    expect(screen.getByTestId('native-glass').contains(screen.getByTestId('menu-glass-wash'))).toBe(true)
  })

  it('blur: the same wash', () => {
    expect(washOf('blur')).toBe(dense)
  })

  it('no blur (Android): nearly opaque', () => {
    expect(washOf('solid')).toBe(plain(withAlpha(dark[GLASS.menu.tone], GLASS.menu.solidAlpha)))
  })

  it('Reduce Transparency: opaque', () => {
    expect(washOf('solid', true)).toMatch(/^rgb\(/)
  })

  it('casts its shadow in every mode, and the panel never clips it', () => {
    for (const mode of ['glass', 'blur', 'solid'] as const) {
      washOf(mode)
      expect(screen.getByTestId('menu-glass').style.boxShadow).not.toBe('')
      expect(getComputedStyle(screen.getByTestId('panel')).overflow).not.toBe('hidden')
      cleanup()
    }
  })
})
