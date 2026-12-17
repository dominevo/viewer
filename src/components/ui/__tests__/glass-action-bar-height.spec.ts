/**
 * @vitest-environment jsdom
 *
 * The action bar is exactly `CARD_ACTION_BAR_HEIGHT` tall on its OUTER box (planning#1294). The native
 * glass view grows to the height its parent offers, so a bar that only sized its content drew as tall as
 * the shell bar row on iOS.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

import { Camera } from '../../../lib/icons.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { ThemeProvider } from '../../../theme/theme-provider.js'
import { CARD_ACTION_BAR_HEIGHT } from '../../camera-card-metrics.js'
import { GlassActionBar } from '../GlassActionBar.js'

vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('GlassActionBar height', () => {
  for (const os of ['ios', 'android', 'web'] as const) {
    it(`states the bar height on the outer box on ${os}`, () => {
      setTestPlatform(os)
      render(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(GlassActionBar, {
            testID: 'bar',
            items: [{ id: 'a', icon: Camera, label: 'a', onPress: () => {} }],
          }),
        ),
      )
      expect(getComputedStyle(screen.getByTestId('bar')).height).toBe(`${CARD_ACTION_BAR_HEIGHT}px`)
    })
  }

  for (const os of ['ios', 'android', 'web'] as const) {
    it(`a taller or dense bar still states its own height on the outer box on ${os}`, () => {
      setTestPlatform(os)
      render(
        React.createElement(
          ThemeProvider,
          null,
          React.createElement(GlassActionBar, {
            testID: 'bar',
            height: 44,
            segment: 'dense',
            leading: React.createElement('span', null, 'lead'),
            items: [
              { id: 'a', icon: Camera, label: 'a', onPress: () => {} },
              { id: 'd', divider: true },
              { id: 'b', icon: Camera, label: 'b', onPress: () => {} },
            ],
          }),
        ),
      )
      expect(getComputedStyle(screen.getByTestId('bar')).height).toBe('44px')
    })
  }

  it('a divider is a hairline, not a control', () => {
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(GlassActionBar, {
          testID: 'bar',
          items: [
            { id: 'a', icon: Camera, label: 'a', onPress: () => {} },
            { id: 'd', divider: true },
            { id: 'b', icon: Camera, label: 'b', onPress: () => {} },
          ],
        }),
      ),
    )
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })
})
