/**
 * @vitest-environment jsdom
 *
 * A switch on the web is painted from the theme, whole (planning#1511). The browser Switch has a teal switched-on
 * thumb and track of its own, and `thumbColor` reaches only its switched-off thumb. `switchWebPaint` names the
 * tracks and ONE knob (white in both themes) for on, off and disabled, and passes nothing on iOS / Android, where
 * the native switch keeps what each call site gives it.
 */
import { afterEach, describe, expect, it } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { THEME } from '../../../theme/tokens.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { Bell } from '../../../lib/icons.js'
import '../../../app/i18n.js'
import { PanelToggleRow } from '../../camera/ActivationRow.js'
import { RuleActionRow } from '../../notifications/RuleActionRow.js'
import { ConfirmProvider } from '../confirm.js'
import { DataListRow } from '../DataListRow.js'
import { ToggleRow } from '../ToggleRow.js'
import { switchWebPaint } from '../switch-paint.js'

const noop = (): void => {}
const pending = (): Promise<unknown> => new Promise(() => {})

/** The browser Switch's own switched-on thumb and track. */
const BROWSER_DEFAULTS = ['rgb(0, 150, 136)', 'rgb(163, 211, 207)', 'rgb(189, 189, 189)'] as const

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

describe('switchWebPaint', () => {
  for (const mode of ['light', 'dark'] as const) {
    const colors = THEME[mode]
    it(`names the tracks and one knob for both states on the web (${mode})`, () => {
      expect(switchWebPaint(colors, 'web')).toEqual({
        trackColor: { false: colors.border, true: colors.primary },
        thumbColor: colors.onPicture,
        activeThumbColor: colors.onPicture,
      })
    })

    it(`passes nothing on iOS and Android (${mode})`, () => {
      expect(switchWebPaint(colors, 'ios')).toEqual({})
      expect(switchWebPaint(colors, 'android')).toEqual({})
    })
  }

  it('dims a disabled switch only when asked, and only on the web', () => {
    expect(switchWebPaint(THEME.dark, 'web', true).style).toEqual({ opacity: 0.55 })
    expect(switchWebPaint(THEME.dark, 'web').style).toBeUndefined()
    expect(switchWebPaint(THEME.dark, 'ios', true)).toEqual({})
  })

  it('the knob is the same light colour in both themes', () => {
    expect(switchWebPaint(THEME.dark, 'web').thumbColor).toBe(switchWebPaint(THEME.light, 'web').thumbColor)
  })
})

describe('a kit switch on the web', () => {
  const rows = [
    ['ToggleRow', true, (value: boolean, disabled: boolean) => React.createElement(ToggleRow, { label: 'Push alerts', value, disabled, onValueChange: noop })],
    ['DataListRow', true, (value: boolean, disabled: boolean) => React.createElement(DataListRow, { title: 'Rule A', control: { kind: 'switch', value, disabled, label: 'Rule A', onChange: noop } })],
    // The panel row has no disabled state.
    ['PanelToggleRow', false, (value: boolean) => React.createElement(PanelToggleRow, { icon: Bell, label: 'Audio level', value, onValueChange: noop })],
  ] as const

  for (const [name, canDisable, draw] of rows) {
    for (const mode of ['light', 'dark'] as const) {
      for (const [state, value, disabled] of [['on', true, false], ['off', false, false], ['disabled on', true, true]] as const) {
        if (disabled && !canDisable) continue
        it(`${name} ${state} paints the theme track and the one knob (${mode})`, () => {
          setTestPlatform('web')
          mount(mode, draw(value, disabled))
          const painted = paintedBackgrounds()
          expect(painted).toContain(rgb(value ? THEME[mode].primary : THEME[mode].border))
          expect(painted).toContain(rgb(THEME[mode].onPicture))
          for (const own of BROWSER_DEFAULTS) expect(painted, `the browser switch default ${own}`).not.toContain(own)
          if (disabled) {
            const dimmed = [...document.querySelectorAll<HTMLElement>('*')].some((el) => el.style.opacity !== '' && Number(el.style.opacity) < 1)
            expect(dimmed, 'a disabled switch reads as disabled').toBe(true)
          }
        })
      }
    }
  }

  // Off: the browser stand-in for the native switch applies `thumbColor` to the switched-off knob only.
  for (const [name, draw] of [
    ['ToggleRow', () => React.createElement(ToggleRow, { label: 'Push alerts', value: false, onValueChange: noop })],
    ['PanelToggleRow', () => React.createElement(PanelToggleRow, { icon: Bell, label: 'Audio level', value: false, onValueChange: noop })],
  ] as const) {
    it(`${name} gives the phone's switch the light knob in the dark theme too`, () => {
      setTestPlatform('ios')
      mount('dark', draw())
      expect(paintedBackgrounds()).toContain(rgb(THEME.dark.onPicture))
    })
  }

  for (const mode of ['light', 'dark'] as const) {
    it(`the rule action row's Enabled (on) and Snooze (off) switches take the same paint (${mode})`, () => {
      setTestPlatform('web')
      mount(
        mode,
        React.createElement(
          ConfirmProvider,
          null,
          React.createElement(RuleActionRow, {
            ruleId: 'a',
            name: 'Rule A',
            actions: { edit: true, remove: true, enableSwitch: true, snoozeSwitch: true },
            enabled: true,
            divided: false,
            onEdit: noop,
            onDelete: noop,
            onSetEnabled: pending,
            snooze: { state: { state: 'off', activeIds: [] }, onSet: pending },
          }),
        ),
      )
      const painted = paintedBackgrounds()
      expect(painted).toContain(rgb(THEME[mode].primary))
      expect(painted).toContain(rgb(THEME[mode].border))
      expect(painted).toContain(rgb(THEME[mode].onPicture))
      for (const own of BROWSER_DEFAULTS) expect(painted, `the browser switch default ${own}`).not.toContain(own)
    })
  }
})
