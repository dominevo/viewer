/**
 * @vitest-environment jsdom
 *
 * planning#1378: the drop shadow is opt-in on NATIVE glass (a group over a flat page asks for it), while blur and
 * solid keep it on by default.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { View } from 'react-native'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { dropShadowShown, GlassSurface } from '../GlassSurface.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
vi.mock('../glass-mode.js', () => ({
  hasNativeGlass: () => true,
  loadGlassView: () => (props: { children?: React.ReactNode }) => React.createElement(View, null, props.children),
  loadGlassContainer: () => null,
  resolveGlassMode: () => 'glass',
}))

afterEach(cleanup)

function shadowOf(shadow?: boolean): string {
  render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(GlassSurface, { testID: 'glass', ...(shadow === undefined ? {} : { shadow }) }),
    ),
  )
  return screen.getByTestId('glass').style.boxShadow
}

describe('GlassSurface drop shadow on native glass', () => {
  it('has none by default', () => {
    expect(shadowOf()).toBe('')
  })

  it('has one when asked', () => {
    expect(shadowOf(true)).not.toBe('')
  })
})

describe('dropShadowShown', () => {
  it('native glass: only when true', () => {
    expect(dropShadowShown('glass', undefined)).toBe(false)
    expect(dropShadowShown('glass', false)).toBe(false)
    expect(dropShadowShown('glass', true)).toBe(true)
  })

  it('blur and solid: on unless false', () => {
    for (const mode of ['blur', 'solid'] as const) {
      expect(dropShadowShown(mode, undefined)).toBe(true)
      expect(dropShadowShown(mode, true)).toBe(true)
      expect(dropShadowShown(mode, false)).toBe(false)
    }
  })
})
