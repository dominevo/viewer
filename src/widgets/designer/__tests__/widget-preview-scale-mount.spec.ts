/**
 * @vitest-environment jsdom
 *
 * The designer preview's gauge in the tree: a gauge with a colour scale paints the scale (one arc per gradient segment, or
 * one solid arc in value mode), a gauge without one paints its ink as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, render } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import { THEME } from '../../../theme/tokens.js'
import '../../../app/i18n.js'
import { newDraft } from '../widget-draft.js'
import { buildPreviewContent } from '../preview-content.js'
import { paletteRoleColor } from '../../../theme/palette-roles.js'
import { scaleColor, type GaugeScale } from '../gauge-scale.js'
import { WidgetFamilyPreview } from '../WidgetFamilyPreview.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

// The shared test stub for react-native-svg drops props; this one keeps the stroke of every path.
vi.mock('react-native-svg', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const react = await import('react')
  const Svg = ({ children }: { children?: React.ReactNode }) => react.createElement('svg', null, children)
  const Path = ({ stroke }: { stroke?: string }) => react.createElement('path', { stroke })
  return { ...actual, default: Svg, Path }
})

afterEach(cleanup)

const base = buildPreviewContent({ ...newDraft('w1'), template: 'gauge', name: 'Tank' }, new Map(), () => 'main')
const content = (scale?: GaugeScale) => ({ ...base, isGauge: true, fraction: 0.8, ...(scale === undefined ? {} : { scale }) })

const strokes = (scale?: GaugeScale): string[] => {
  const { container } = render(
    React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { family: 'small', content: content(scale) })),
  )
  return [...container.querySelectorAll('path')].map((path) => path.getAttribute('stroke') ?? '')
}

describe('WidgetFamilyPreview gauge colour scale', () => {
  it('paints the ink when the gauge has no scale', () => {
    const drawn = strokes()
    expect(drawn).toHaveLength(2)
    expect(drawn[1]).toBe(paletteRoleColor(THEME.light, base.role))
  })

  it('paints one solid arc in the scale colour at the value in value mode', () => {
    const scale: GaugeScale = { mode: 'value', from: 'info', mid: 'warning', to: 'danger' }
    const drawn = strokes(scale)
    expect(drawn).toHaveLength(2)
    expect(drawn[1]).toBe(scaleColor(THEME.light, scale, 0.8))
  })

  it('paints the gradient as several arcs that run from the first colour toward the last', () => {
    const scale: GaugeScale = { mode: 'gradient', from: 'info', to: 'danger' }
    const drawn = strokes(scale)
    expect(drawn.length).toBeGreaterThan(3)
    expect(drawn[1]).not.toBe(drawn[drawn.length - 1])
    expect(new Set(drawn.slice(1)).size).toBeGreaterThan(3)
  })
})
