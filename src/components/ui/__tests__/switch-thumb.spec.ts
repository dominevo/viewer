/**
 * @vitest-environment jsdom
 *
 * The thumb of a switched-on Switch on the web (planning#1511). The browser Switch paints a switched-on thumb
 * from its own `activeThumbColor`, a teal that no theme has, so it sat beside the accent track. The kit names
 * the theme colour for it on the web and passes nothing on iOS / Android, where the native switch is unchanged.
 */
import { afterEach, describe, expect, it } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { THEME } from '../../../theme/tokens.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { DataListRow } from '../DataListRow.js'
import { ToggleRow } from '../ToggleRow.js'
import { switchWebThumb } from '../switch-paint.js'

const noop = (): void => {}

/** `#rrggbb` as the browser reports a computed colour. */
function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

/** Every background the mounted tree paints. */
function paintedBackgrounds(): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>('*')].map((el) => el.style.backgroundColor).filter((c) => c !== '')
}

function mount(mode: 'light' | 'dark', child: React.ReactElement): void {
  render(React.createElement(ThemeProvider, { initialPreference: mode, children: child }))
}

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

describe('switchWebThumb', () => {
  for (const mode of ['light', 'dark'] as const) {
    it(`names the theme's raised layer for the switched-on thumb on the web (${mode})`, () => {
      expect(switchWebThumb(THEME[mode], 'web')).toEqual({ activeThumbColor: THEME[mode].backgroundElevated })
    })

    it(`passes nothing on iOS and Android (${mode})`, () => {
      expect(switchWebThumb(THEME[mode], 'ios')).toEqual({})
      expect(switchWebThumb(THEME[mode], 'android')).toEqual({})
    })
  }
})

describe('a switched-on kit switch on the web', () => {
  const rows = [
    ['ToggleRow', () => React.createElement(ToggleRow, { label: 'Push alerts', value: true, onValueChange: noop })],
    ['DataListRow', () => React.createElement(DataListRow, { title: 'Rule A', control: { kind: 'switch', value: true, label: 'Rule A', onChange: noop } })],
  ] as const

  for (const [name, draw] of rows) {
    for (const mode of ['light', 'dark'] as const) {
      it(`${name} paints the thumb from the theme beside the accent track (${mode})`, () => {
        setTestPlatform('web')
        mount(mode, draw())
        const painted = paintedBackgrounds()
        expect(painted).toContain(rgb(THEME[mode].primary))
        expect(painted).toContain(rgb(THEME[mode].backgroundElevated))
        expect(painted, 'the browser switch default thumb').not.toContain('rgb(0, 150, 136)')
      })
    }
  }
})
