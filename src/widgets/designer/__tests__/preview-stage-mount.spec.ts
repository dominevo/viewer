/**
 * @vitest-environment jsdom
 *
 * The designer's preview draws the chosen slot and nothing else (planning#1653): its two looks side by side, with no
 * selector; and what a screen reader says of it keeps the unit that is not drawn.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { FAMILIES_OF_PLACE, WIDGET_PLACES } from '../create-flow.js'
import { PreviewStage, stageScale } from '../create/PreviewStage.js'
import { everyFormat, slotGauge, slotValue } from '../fixtures/designer-fixtures.js'
import { buildPreviewContent } from '../preview-content.js'
import type { WidgetDraft } from '../widget-draft.js'
import { previewSize } from '../WidgetFamilyPreview.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

afterEach(cleanup)

const mount = (draft: WidgetDraft): void => {
  const content = buildPreviewContent(draft, new Map([['main', '12.5 °C']]), () => 'main')
  render(React.createElement(ThemeProvider, null, React.createElement(PreviewStage, { place: draft.place, families: draft.families, content })))
}
/** The formats drawn, as `<format>-<look>`, in order. */
const drawn = (): readonly string[] =>
  screen.getAllByRole('img').flatMap((node) => (node.getAttribute('data-testid') ?? node.getAttribute('testid') ?? '').replace('widget-preview-', '') || [])

describe('PreviewStage', () => {
  it('draws a slot of the watch twice, by day and by night, and offers nothing to switch', () => {
    mount(slotGauge('watch', 'accessoryCorner'))
    expect(drawn()).toEqual(['accessoryCorner-colour', 'accessoryCorner-oneHue'])
    expect(screen.getByText('Colour')).toBeTruthy()
    expect(screen.getByText('Night')).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
  })

  it('names the second look of the Home Screen, and draws the one look the lock screen has', () => {
    mount(slotGauge('home', 'small'))
    expect(drawn()).toEqual(['small-colour', 'small-oneHue'])
    expect(screen.getByText('Tinted')).toBeTruthy()
    cleanup()
    mount(slotGauge('lock', 'accessoryRectangular'))
    expect(drawn()).toEqual(['accessoryRectangular-oneHue'])
  })

  it('draws every format a widget saved with several has, in each look', () => {
    mount(everyFormat(slotGauge('watch', 'accessoryCircular')))
    expect(drawn()).toHaveLength(8)
  })

  it('writes the number alone, and says it with its unit', () => {
    mount(slotValue('home', 'small'))
    const [day] = screen.getAllByRole('img')
    expect(day?.textContent).toContain('12.5')
    expect(day?.textContent).not.toContain('°')
    expect(day?.getAttribute('aria-label')).toBe('Small, Temperature, 12.5°C')
  })

  it('fits two of any slot side by side on the narrowest phone', () => {
    for (const place of WIDGET_PLACES) {
      for (const family of FAMILIES_OF_PLACE[place]) {
        const size = previewSize(place, family)
        if (size !== undefined) expect(size.width * stageScale(size, 132, 112), family).toBeLessThanOrEqual(132)
      }
    }
  })
})
