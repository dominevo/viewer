/**
 * @vitest-environment jsdom
 *
 * The anchored menu's card (operator, 2026-12-25): dense glass, detached from its button, with a shadow the card does
 * not clip, as wide as its entries when asked, and placed from its MEASURED box.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, screen } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { deliverLayoutTo } from '../../../testing/layout-control.js'
import { setTestPlatform } from '../../../testing/platform-control.js'
import { MENU } from '../../../theme/tokens.js'
import { AnchoredMenu, type AnchoredMenuProps } from '../AnchoredMenu.js'
import { DROPDOWN_GAP, DROPDOWN_GUTTER } from '../dropdown-placement.js'
import { MenuRow } from '../MenuRow.js'

vi.mock('../../../hooks/use-viewport-size.js', () => ({ useViewportSize: () => ({ width: 390, height: 844 }) }))

afterEach(() => {
  cleanup()
  setTestPlatform('ios')
})

const ANCHOR = { x: 326, y: 60, width: 44, height: 40 }

function mountMenu(props: Partial<AnchoredMenuProps> = {}): HTMLElement {
  const children = React.createElement(MenuRow, { label: 'Reload', onPress: () => {} })
  mountScreen(
    React.createElement(AnchoredMenu, { visible: true, onRequestClose: () => {}, anchor: ANCHOR, align: 'end', children, ...props }),
  )
  return screen.getByTestId('anchored-menu-card')
}

const px = (value: string): number => Number.parseFloat(value)

describe('the anchored menu card', () => {
  it('stands off its button by the menu gap', () => {
    expect(DROPDOWN_GAP).toBe(MENU.gap)
    const card = mountMenu()
    expect(px(getComputedStyle(card.parentElement as HTMLElement).top)).toBe(ANCHOR.y + ANCHOR.height + MENU.gap)
  })

  it('does not clip its own shadow: the card is open, the body inside it is the clip', () => {
    const card = mountMenu()
    expect(getComputedStyle(card).overflow).not.toBe('hidden')
    expect(screen.getByTestId('menu-glass').style.boxShadow).not.toBe('')
    const body = getComputedStyle(screen.getByTestId('anchored-menu-body'))
    expect(body.overflowY).toBe('hidden')
    expect(px(body.borderTopLeftRadius)).toBe(MENU.radius)
  })

  it('is as tall as its rows: the scroll inside it never grows to the tallest the card may be', () => {
    const scroll = mountMenu({ fit: true }).querySelector('[data-testid="anchored-menu-body"]')?.firstElementChild as HTMLElement
    expect(getComputedStyle(scroll).flexGrow).toBe('0')
  })

  it('a menu sized to its entries has bounds, never a width of its own', () => {
    const card = getComputedStyle(mountMenu({ fit: true }))
    expect(card.width).not.toMatch(/px/)
    expect(px(card.minWidth)).toBe(MENU.minWidth)
    expect(px(card.maxWidth)).toBe(390 - 2 * DROPDOWN_GUTTER)
  })

  it('hangs a fitted menu by its measured width: the right edges line up', () => {
    const card = mountMenu({ fit: true })
    deliverLayoutTo(card, { width: 236, height: 104 })
    expect(DROPDOWN_GUTTER + px(getComputedStyle(card).left)).toBe(ANCHOR.x + ANCHOR.width - 236)
  })

  it('opening above, it sits on the anchor by its measured height, not the estimate', () => {
    const card = mountMenu({ anchor: { ...ANCHOR, y: 780 }, estimatedHeight: 400 })
    deliverLayoutTo(card, { width: 256, height: 104 })
    expect(px(getComputedStyle(card.parentElement as HTMLElement).top)).toBe(780 - MENU.gap - 104)
  })

  it('the body keeps the width the caller asked for, inside the inset', () => {
    expect(px(getComputedStyle(mountMenu({ minWidth: 240 })).width)).toBe(240 + 2 * MENU.inset)
  })

  it('is glass on the web: the page blurs behind a wash that is its own layer', () => {
    setTestPlatform('web')
    mountMenu()
    expect(screen.getByTestId('menu-glass-wash')).toBeTruthy()
    expect(screen.getByTestId('menu-glass').innerHTML).toMatch(/backdrop-filter|backdropFilter/i)
  })
})
