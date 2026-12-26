// @vitest-environment jsdom
/**
 * Every menu is ONE readable glass: the People `⋯` menu read as bare text over
 * the face grid on iOS (operator, 2026-10-22). The native system glass is
 * nearly clear over pictures and may not draw at all inside a parent that
 * fades in from opacity 0 — which is every anchored menu — so the menu fill
 * lays its own dense wash over it (`GLASS.menu`). The tab-level section
 * selector wears the tab bar's glass.
 */
import { afterEach, describe, expect, it } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { SegmentedControl } from '../SegmentedControl.js'

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (rel: string): string => readFileSync(path.join(SRC, rel), 'utf8')

afterEach(cleanup)

describe('the menu glass', () => {
  it('every anchored menu (the ⋯ overflow included) is drawn on the menu fill', () => {
    expect(read('components/ui/AnchoredMenu.tsx')).toContain('<MenuGlassFill />')
    expect(read('components/ui/RowsMenu.tsx')).toContain('<AnchoredMenu')
    expect(read('components/ui/HeaderOverflowMenu.tsx')).toContain('<RowsMenu')
  })

  it('the menu fill is the menu glass, and a dense surface draws its wash on the native glass too', () => {
    expect(read('components/ui/GlassPanel.tsx')).toMatch(/<GlassSurface[^>]*variant="menu"/)
    const surface = read('components/ui/GlassSurface.tsx')
    const nativeBranch = surface.slice(surface.lastIndexOf('<NativeGlass'), surface.lastIndexOf('</NativeGlass>'))
    expect(nativeBranch).toMatch(/dense \? \(\s*<View[^>]*denseWash\(look\)/)
  })

  it('a Library menu body never claims a width of its own — the card (240 for the sort menu) owns it', () => {
    // A 260 minWidth inside a 240 card cut the sort menu's checkboxes at the right edge.
    // The body of every selector card, the Library menus included.
    const src = read('components/ui/selector/SelectorSurface.tsx')
    const at = src.indexOf('popoverBody: {')
    expect(at).toBeGreaterThan(-1)
    const body = src.slice(at, src.indexOf('}', at))
    expect(body).not.toMatch(/minWidth|width:/)
  })

  it('the tab-level section selector is the glass segmented control', () => {
    expect(read('components/ui/ScopeBar.tsx')).toContain('variant="glass"')
    const glass = mountScreen(
      React.createElement(SegmentedControl, {
        options: [{ value: 'events', label: 'Events' }, { value: 'people', label: 'People' }],
        value: 'events',
        onChange: () => undefined,
        variant: 'glass',
      }),
    )
    expect(glass.getByTestId('segmented-control-glass')).toBeTruthy()
    glass.unmount()
    const solid = mountScreen(
      React.createElement(SegmentedControl, {
        options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }],
        value: 'a',
        onChange: () => undefined,
      }),
    )
    expect(solid.queryByTestId('segmented-control-glass')).toBeNull()
  })
})
