/**
 * @vitest-environment jsdom
 *
 * `KitScreenScroll` (host API 13): the content's bottom padding is the caller's base plus the
 * bottom-bar inset under AppSections, and only the base outside it.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import React from 'react'

import { screenScrollContentStyle } from '../../components/ui/kit-screen-scroll-model.js'
import { KitScreenScroll } from '../../components/ui/KitScreenScroll.js'
import { BottomNavInsetProvider } from '../../navigation/bottom-nav-inset.js'
import { SheetModal } from '../../components/ui/SheetModal.js'

afterEach(cleanup)

function paddingBottomOf(container: HTMLElement): string {
  const content = container.querySelector('[data-testid="body"]')?.parentElement
  return content?.style.paddingBottom ?? ''
}

function mount(inset: number | null, style: object): HTMLElement {
  const h = React.createElement
  const scroll = h(KitScreenScroll, { contentContainerStyle: style }, h('span', { 'data-testid': 'body' }))
  const { container } = render(inset === null ? scroll : h(BottomNavInsetProvider, { inset, children: scroll }))
  return container
}

describe('screenScrollContentStyle', () => {
  it('adds the inset to the declared bottom padding, falling back through vertical and all-round', () => {
    expect(screenScrollContentStyle({ paddingBottom: 8 }, 60).paddingBottom).toBe(68)
    expect(screenScrollContentStyle({ paddingVertical: 10 }, 60).paddingBottom).toBe(70)
    expect(screenScrollContentStyle({ padding: 16, gap: 4 }, 60)).toMatchObject({ padding: 16, gap: 4, paddingBottom: 76 })
    expect(screenScrollContentStyle(undefined, 60).paddingBottom).toBe(60)
  })

  it('is the base padding alone when there is no inset', () => {
    expect(screenScrollContentStyle({ padding: 16 }, 0).paddingBottom).toBe(16)
  })
})

describe('KitScreenScroll', () => {
  it('includes the bar inset in the content padding under AppSections', () => {
    expect(paddingBottomOf(mount(72, { padding: 16 }))).toBe('88px')
  })

  it('is only the base padding outside AppSections', () => {
    expect(paddingBottomOf(mount(null, { padding: 16 }))).toBe('16px')
  })

  it('is only the base padding inside a sheet, which covers the bar', () => {
    const h = React.createElement
    const scroll = h(KitScreenScroll, { contentContainerStyle: { padding: 16 } }, h('span', { 'data-testid': 'body' }))
    const sheet = h(SheetModal, { visible: true, onClose: () => undefined, backdropLabel: 'close', children: scroll })
    render(h(BottomNavInsetProvider, { inset: 72, children: sheet }))
    expect(paddingBottomOf(document.body)).toBe('16px')
  })
})
