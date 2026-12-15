/**
 * @vitest-environment jsdom
 *
 * The tile variants in the tree: the action of a card stays its own focusable element (the card must not be one
 * accessible blob), TileSmall speaks title + state + action and is inert when it has no live action, and a chip
 * drops the badge.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { TileChip } from '../TileChip.js'
import { TileMedium } from '../TileMedium.js'
import { TileSmall } from '../TileSmall.js'
import { TileWide } from '../TileWide.js'
import type { TileAction, TileVisual } from '../tile-types.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))
afterEach(cleanup)

const visual: TileVisual = { icon: 'lock', tone: 'success', fill: 'solid', badge: 'lock' }
const wrap = (el: React.ReactElement) => render(React.createElement(ThemeProvider, null, el))
const action = (over: Partial<TileAction> = {}): TileAction => ({ label: 'Unlock', onPress: vi.fn(), ...over })

describe('TileMedium / TileWide', () => {
  for (const [name, Tile] of [['TileMedium', TileMedium], ['TileWide', TileWide]] as const) {
    it(`${name}: the action is its own button and the text is one element`, () => {
      const a = action()
      wrap(React.createElement(Tile, { visual, title: 'Front door', subtitle: 'Locked', action: a }))
      const button = screen.getByRole('button', { name: 'Unlock' })
      fireEvent.click(button)
      expect(a.onPress).toHaveBeenCalledTimes(1)
      expect(screen.getByLabelText('Front door, Locked')).toBeTruthy()
    })
  }
})

describe('TileSmall', () => {
  it('speaks title, state and action, and presses the action', () => {
    const a = action()
    wrap(React.createElement(TileSmall, { visual, title: 'Front door', subtitle: 'Locked', action: a }))
    fireEvent.click(screen.getByRole('button', { name: 'Front door, Locked, Unlock' }))
    expect(a.onPress).toHaveBeenCalledTimes(1)
  })
  it('is inert when disabled, busy or without an action', () => {
    for (const a of [action({ disabled: true }), action({ busy: true }), undefined]) {
      cleanup()
      const onPress = a?.onPress
      wrap(React.createElement(TileSmall, { visual, title: 'Front door', subtitle: 'Locked', action: a }))
      const cell = screen.getByRole('button')
      fireEvent.click(cell)
      if (onPress !== undefined) expect(onPress).not.toHaveBeenCalled()
      expect(cell.getAttribute('aria-disabled')).toBe('true')
    }
  })
})

describe('TileChip', () => {
  it('draws the same with and without a badge: it drops the badge at chip size', () => {
    const html = (v: TileVisual): string => {
      cleanup()
      return wrap(React.createElement(TileChip, { visual: v, title: 'Front door', subtitle: 'Locked' })).container.innerHTML
    }
    expect(html(visual)).toBe(html({ ...visual, badge: undefined }))
  })
})
