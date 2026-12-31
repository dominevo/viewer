/**
 * @vitest-environment jsdom
 *
 * A bar menu opened again is placed from its button as it is now, not from where it was before a rotation
 * (planning#1783).
 */
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ViewInstance } from 'react-native'

import { setTestPlatform } from '../../../testing/platform-control.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { PlaybackBarPopover } from '../../camera/theater/PlaybackBarPopover.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
// The card reports a size, as a native layout would.
vi.mock('../GlassPanel.js', () => ({
  GlassPanel: (p: { onLayout?: (e: unknown) => void; style?: unknown; children?: React.ReactNode }) => {
    const { onLayout } = p
    React.useEffect(() => onLayout?.({ nativeEvent: { layout: { width: 100, height: 60 } } }), [onLayout])
    return React.createElement('div', { 'data-testid': 'card', 'data-style': JSON.stringify(p.style) }, p.children)
  },
}))

afterEach(cleanup)

const cardStyle = (): string => screen.getByTestId('card').getAttribute('data-style') ?? ''

describe('a bar menu opened again', () => {
  it('does not use the place its button had the last time', () => {
    setTestPlatform('ios')
    setTestViewport({ width: 800, height: 600 })
    let at: number | null = 500
    const anchorRef = {
      current: {
        measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) => {
          if (at !== null) done(at, 400, 40, 40)
        },
      } as unknown as ViewInstance,
    }
    const element = (open: boolean): React.ReactElement =>
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(PlaybackBarPopover, { open, onClose: () => {}, anchorRef, children: () => null }),
      )
    const view = render(element(true))
    const first = cardStyle()
    expect(first).toContain('"left":')
    act(() => view.rerender(element(false)))

    // The button has not answered yet: nothing may be drawn where it used to be.
    at = null
    act(() => view.rerender(element(true)))
    expect(cardStyle()).toContain('"opacity":0')

    act(() => view.rerender(element(false)))
    at = 100
    act(() => view.rerender(element(true)))
    expect(cardStyle()).toContain('"left":')
    expect(cardStyle()).not.toBe(first)
  })
})
