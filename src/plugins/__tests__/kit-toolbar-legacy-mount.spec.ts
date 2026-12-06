/**
 * @vitest-environment jsdom
 *
 * The kit `ScreenToolbar` for an app that marks no action `overflow` keeps the old path: declared
 * order, the base toolbar's width-fit, no two-action cap and no forced `plus` last (hostApi 1-3 apps
 * load on a host at 4 and must render as before). `overflow: true` opts into the API 4 rule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

import { ThemeProvider } from '../../theme/theme-provider.js'
import '../../app/i18n.js'
import { setTestViewport } from '../../testing/viewport-control.js'
import { ScreenToolbar } from '../kit-toolbar.js'
import type { KitHeaderAction } from '../kit-shell.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

const noop = (): void => undefined
const actions: KitHeaderAction[] = [
  { id: 'add', icon: 'plus', label: 'Add thing', onPress: noop },
  { id: 'refresh', icon: 'refresh', label: 'Refresh thing', onPress: noop },
  { id: 'share', icon: 'share', label: 'Share thing', onPress: noop },
]

function drawn(list: KitHeaderAction[]): string[] {
  const { container } = render(React.createElement(ThemeProvider, null, React.createElement(ScreenToolbar, { title: 'T', actions: list })))
  const labels = list.map((a) => a.label)
  const html = container.innerHTML
  return labels.filter((l) => html.includes(l)).sort((a, b) => html.indexOf(a) - html.indexOf(b))
}

beforeEach(() => setTestViewport({ width: 1024, height: 768 }))
afterEach(cleanup)

describe('kit ScreenToolbar legacy path', () => {
  it('draws three actions with no overflow flag in declared order, all fitting the wide bar', () => {
    expect(drawn(actions)).toEqual(['Add thing', 'Refresh thing', 'Share thing'])
  })

  it('an action with overflow:true opts into the two-visible rule: the third goes behind the menu, plus stays last of the visible', () => {
    const shown = drawn([...actions.slice(0, 2), { ...actions[2]!, overflow: true }])
    expect(shown).toEqual(['Refresh thing', 'Add thing'])
  })
})
