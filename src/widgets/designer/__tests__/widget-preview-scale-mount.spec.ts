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
import { THEME, TYPOGRAPHY, withAlpha } from '../../../theme/tokens.js'
import '../../../app/i18n.js'
import type { WidgetFamily } from '../create-flow.js'
import { everyFormat, stationGauge, titledList } from '../fixtures/designer-fixtures.js'
import { INK_LEVEL, LEGIBLE_POINTS, faceEnds } from '../preview-metrics.js'
import { newDraft, type WidgetDraft } from '../widget-draft.js'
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

const base = buildPreviewContent({ ...newDraft('w1', 'home', 'gauge'), name: 'Tank', bindings: [{ key: 'main', deviceId: 1 }] }, new Map(), () => 'main')
const content = (scale?: GaugeScale) => ({ ...base, fraction: 0.8, ...(scale === undefined ? {} : { scale }) })

const strokes = (scale?: GaugeScale): string[] => {
  const { container } = render(
    React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place: 'home', family: 'small', content: content(scale) })),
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

describe('WidgetFamilyPreview arc coloured all along', () => {
  const face = (fraction: number | null, change: Partial<typeof base>, look?: 'colour' | 'oneHue'): readonly string[] => {
    cleanup()
    const drawn = { ...buildPreviewContent({ ...stationGauge(), ringFill: 'all' }, new Map(), () => 'main'), fraction, ...change }
    const { container } = render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place: 'watch', family: 'accessoryCircular', content: drawn, ...(look === undefined ? {} : { look }) })))
    return [...container.querySelectorAll('path')].map((path) => path.getAttribute('stroke')).filter((stroke): stroke is string => stroke !== null)
  }

  it('is one colour on both sides of the marker, or the scale along it', () => {
    const single = face(0.5, {})
    expect(single).toHaveLength(2)
    expect(new Set(single).size).toBe(1)
    const scaled = face(0.5, { scale: { mode: 'gradient', from: 'success', to: 'danger' } })
    expect(new Set(scaled).size).toBeGreaterThan(10)
  })

  it('without a value is the plain track, with no marker', () => {
    expect(face(null, {})).toHaveLength(1)
    expect(face(null, {})[0]).not.toBe(face(0.5, {})[0])
  })

  it('zones on a round face are bands on the arc, in levels of one hue', () => {
    const zones = { coloured: false, thresholds: [0.25, 0.7] }
    expect(new Set(face(0.5, zones)).size).toBe(3)
    expect(new Set(face(0.5, zones, 'oneHue')).size).toBe(3)
  })
})

describe('WidgetFamilyPreview draws the design', () => {
  const station = new Map([['7 weather-station temperature', '12.5 °C'], ['7 weather-station temperatureMin', '5 °C'], ['7 weather-station temperatureMax', '20 °C']])
  const byPath = (binding: { readonly deviceId: number; readonly cap?: string; readonly path?: string }): string => `${String(binding.deviceId)} ${binding.cap ?? ''} ${binding.path ?? ''}`
  const text = (draft: WidgetDraft, family: WidgetFamily, look?: 'colour' | 'oneHue'): string => {
    cleanup()
    const drawn = buildPreviewContent(draft, station, byPath)
    return render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place: draft.place, family, content: drawn, ...(look === undefined ? {} : { look }) }))).container.textContent ?? ''
  }

  it('the ring on a round face carries its ends, which are device values', () => {
    expect(text(stationGauge(), 'accessoryCircular')).toBe('12.5520')
    expect(text({ ...stationGauge(), variant: 'full' }, 'accessoryCircular')).toBe('12.5')
  })

  it('a full ring draws the icon only when it was picked, and the percent sign with the number', () => {
    const full: WidgetDraft = { ...stationGauge(), variant: 'full' }
    const icon = (draft: WidgetDraft): boolean => {
      text(draft, 'accessoryCircular')
      return document.querySelector('[data-testid="widget-preview-ring-icon"]') !== null
    }
    expect(icon(full)).toBe(false)
    expect(icon({ ...full, icon: 'thermometer' })).toBe(true)
    expect(icon({ ...stationGauge(), icon: 'thermometer' })).toBe(false)
    station.set('7 weather-station temperature', '68 %')
    expect(text(full, 'accessoryCircular')).toBe('68%')
    expect(text({ ...full, showUnit: false }, 'accessoryCircular')).toBe('68')
    station.set('7 weather-station temperature', '12.5 °C')
  })

  it('an arc in the rectangular format writes its ends, and gives them back as a text where they would be too small', () => {
    expect(text(stationGauge(), 'accessoryRectangular')).toBe('12.5520Temperature12.5°C')
    const wide = new Map([['7 weather-station temperature', '1018 hPa'], ['7 weather-station temperatureMin', '980 hPa'], ['7 weather-station temperatureMax', '1040 hPa']])
    const drawn = (place: 'watch' | 'lock', readings: ReadonlyMap<string, string>, draft: WidgetDraft = stationGauge()): string => {
      cleanup()
      const content = buildPreviewContent({ ...draft, place }, readings, byPath)
      return render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place, family: 'accessoryRectangular', content }))).container.textContent ?? ''
    }
    expect(drawn('watch', wide)).toBe('1018Temperature1018\u00A0hPa980 – 1040')
    expect(drawn('watch', wide, { ...stationGauge(), showRangeUnit: true })).toBe('1018Temperature1018\u00A0hPa980 – 1040\u00A0hPa')
    wide.delete('7 weather-station temperatureMin')
    expect(drawn('watch', wide)).toBe('1018Temperature1018\u00A0hPa— – 1040')
  })

  it('ends whose decimals make them small are written whole, unless that is no range or moves them far, and never follow the value', () => {
    const drawn = (min: string, max: string, place: 'watch' | 'lock' = 'watch', value = '9.5'): string => {
      cleanup()
      const readings = new Map([['7 weather-station temperature', `${value} °C`], ['7 weather-station temperatureMin', min], ['7 weather-station temperatureMax', max]])
      const content = buildPreviewContent({ ...stationGauge(), place }, readings, byPath)
      return render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place, family: 'accessoryCircular', content }))).container.textContent ?? ''
    }
    expect(drawn('7.4', '15.8')).toBe('9.5716')
    expect(drawn('7.4', '15.8', 'lock')).toBe('9.57.415.8')
    expect(drawn('-0.4', '12.5')).toBe('9.5013')
    expect(drawn('-12.5', '-3.2')).toBe('9.5-13-3')
    expect(drawn('20.6', '21.4')).toBe('9.520.621.4')
    for (const value of ['7.4', '8.9', '12.3', '13.5']) expect(drawn('7.4', '12.3', 'watch', value)).toBe(`${value}712`)
    for (const value of ['20.7', '21.0', '21.2']) expect(drawn('20.6', '21.4', 'watch', value)).toBe(`${value}20.621.4`)
    expect(drawn('3.6', '4.4', 'watch', '4.2')).toBe('4.23.64.4')
    expect(drawn('3.4', '5.6', 'watch', '4.2'), '0.4 of 2.2').toBe('4.23.45.6')
    expect(drawn('2.4', '6.4', 'watch', '4.2'), 'exactly a tenth').toBe('4.226')
    expect(drawn('-12.5', '8.4', 'watch', '4.2')).toBe('4.2-138')
    expect(drawn('7', '12', 'watch', '8.9')).toBe('8.9712')
  })

  it('an end alone stays exact while it can be read', () => {
    const readings = new Map([['7 weather-station temperature', '9.5 °C'], ['7 weather-station temperatureMin', '12.6 °C']])
    const drawn = buildPreviewContent(stationGauge(), readings, byPath)
    expect(drawn.isWholeClose).toBe(false)
    expect(faceEnds(drawn, 50)).toMatchObject({ low: '12.6', high: '' })
  })

  it('the ends of a round face are semibold, a unit under a value is medium', () => {
    const weight = (draft: WidgetDraft, written: string): string => {
      text(draft, 'accessoryCircular')
      const label = [...document.querySelectorAll<HTMLElement>('div')].find((d) => d.children.length === 0 && d.textContent === written)
      return label === undefined ? 'not drawn' : getComputedStyle(label).fontWeight
    }
    for (const variant of ['arc', 'stack'] as const) {
      for (const end of ['5', '20']) expect(weight({ ...stationGauge(), variant }, end), `${variant} ${end}`).toBe(TYPOGRAPHY.weight.bold)
    }
    const value: WidgetDraft = { ...everyFormat(newDraft('w1', 'watch', 'value')), showUnit: true, bindings: stationGauge().bindings }
    expect(weight(value, '°C')).toBe(TYPOGRAPHY.weight.medium)
    expect(weight({ ...value, variant: 'trend' }, '3h')).toBe(TYPOGRAPHY.weight.medium)
  })

  it('a trend is an arrow and the change under a round value, and beside a rectangular one', () => {
    const trend: WidgetDraft = { ...everyFormat(newDraft('w1', 'watch', 'value')), showUnit: true, name: 'Garden', bindings: stationGauge().bindings, variant: 'trend' }
    expect(text(trend, 'accessoryCircular')).toBe('12.53h')
    expect(text(trend, 'accessoryRectangular')).toBe('Garden12.5°C3h')
    expect(text({ ...trend, variant: 'number' }, 'accessoryCircular')).toBe('12.5°C')
  })

  it('a trend without units has its change after the arrow on the Home Screen, as the phone draws it', () => {
    const trend: WidgetDraft = { ...everyFormat(newDraft('w1', 'home', 'value')), showUnit: false, name: 'Garden', bindings: stationGauge().bindings, variant: 'trend' }
    expect(text(trend, 'small')).toBe('Garden12.53h')
    expect(text(trend, 'medium')).toBe('Garden12.53h')
    expect(text({ ...trend, showUnit: true }, 'small')).toBe('Garden12.5°C3h')
  })

  it('a chart is a small line under a round value, without the unit; the extremes keep the unit', () => {
    const line: WidgetDraft = { ...everyFormat(newDraft('w1', 'watch', 'line')), showUnit: true, name: 'Garden', bindings: stationGauge().bindings }
    for (const variant of ['line', 'area', 'bars'] as const) expect(text({ ...line, variant }, 'accessoryCircular'), variant).toBe('12.5')
    expect(text({ ...line, variant: 'extremes' }, 'accessoryCircular')).toBe('12.5°C')
  })

  it('the corner of a watch face: the value, with its curved gauge and ends or a curved label', () => {
    expect(text(stationGauge(), 'accessoryCorner')).toBe('12.5°520')
    expect(text({ ...stationGauge(), variant: 'stack' }, 'accessoryCorner')).toBe('12.5°520')
    const value: WidgetDraft = { ...everyFormat(newDraft('w1', 'watch', 'value')), showUnit: true, name: 'Garden', bindings: stationGauge().bindings }
    expect(text(value, 'accessoryCorner')).toBe('12.5°Garden')
    station.set('7 weather-station temperature', '1018 hPa')
    expect(text(value, 'accessoryCorner')).toBe('1018hPa · Garden')
    station.set('7 weather-station temperature', '12.5 °C')
  })

  it('a grid on a rectangular face writes the names of all its values, or of none', () => {
    const grid: WidgetDraft = { ...titledList(), title: '', variant: 'grid', bindings: titledList().bindings.slice(0, 2) }
    const named = text(grid, 'accessoryRectangular')
    for (const binding of grid.bindings) expect(named).toContain(binding.label ?? '?')
    const [first, second] = grid.bindings
    if (first === undefined || second === undefined) throw new Error('two values')
    for (const label of ['', 'On the north side of house']) {
      expect(text({ ...grid, bindings: [first, { ...second, label }] }, 'accessoryRectangular'), label).not.toContain(first.label)
    }
  })

  it('three rows: minimum, value, maximum, with the units the design asks for', () => {
    const stack: WidgetDraft = { ...stationGauge(), variant: 'stack' }
    expect(text(stack, 'accessoryRectangular')).toBe('512.5°CTemperature20')
    expect(text({ ...stack, showUnit: false, showRangeUnit: true }, 'accessoryRectangular')).toBe('5°C12.5Temperature20°C')
    expect(text({ ...stack, name: 'Temperature on the north balcony' }, 'accessoryRectangular'), 'a name with no room is left out').toBe('512.5°C20')
  })

  it('three rows on a round face grow with it, and both ends of a face share one size', () => {
    const wide = new Map([['7 weather-station temperature', '1018'], ['7 weather-station temperatureMin', '980'], ['7 weather-station temperatureMax', '1040']])
    const sizes = (draft: WidgetDraft): ReadonlyMap<string, string> => {
      cleanup()
      const { container } = render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place: draft.place, family: 'accessoryCircular', content: buildPreviewContent(draft, wide, byPath) })))
      return new Map([...container.querySelectorAll<HTMLElement>('div')].filter((d) => d.children.length === 0 && d.textContent !== '').map((d) => [d.textContent ?? '', getComputedStyle(d).fontSize]))
    }
    for (const variant of ['arc', 'stack'] as const) {
      const drawn = sizes({ ...stationGauge(), variant, place: 'lock' })
      expect(drawn.get('980')).toBeTruthy()
      expect(drawn.get('980')).toBe(drawn.get('1040'))
    }
    // Four figures are still read on the largest watch face.
    expect(Number.parseFloat(sizes({ ...stationGauge(), variant: 'arc' }).get('980') ?? '')).toBeGreaterThanOrEqual(LEGIBLE_POINTS)
    expect(sizes({ ...stationGauge(), variant: 'stack' }).has('980')).toBe(true)
    // As large as four figures can be on a 50 pt watch face and on the 76 pt one of the lock screen.
    expect(sizes({ ...stationGauge(), variant: 'stack' }).get('1018')).toBe(`${45 / (4 * 0.66)}px`)
    const lock = sizes({ ...stationGauge(), variant: 'stack', place: 'lock' }).get('1018')
    expect(Number.parseFloat(lock ?? '')).toBeCloseTo((76 * 0.9) / (4 * 0.66), 3)
    const plain = { ...newDraft('w1', 'lock', 'value'), bindings: stationGauge().bindings }
    expect(sizes(plain).get('1018')).toBe(lock)
  })

  it('in one hue the scale and the zone colours are gone, and the empty part of a round face stays bright', () => {
    const drawn = buildPreviewContent({ ...stationGauge(), scale: { mode: 'value', from: 'info', mid: null, to: 'danger' } }, station, byPath)
    const arcs = (look: 'colour' | 'oneHue'): readonly string[] => {
      cleanup()
      const { container } = render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place: 'watch', family: 'accessoryCircular', content: drawn, look })))
      return [...container.querySelectorAll('path')].map((path) => path.getAttribute('stroke') ?? '').filter((stroke) => stroke !== '')
    }
    // The filled part, then the empty one: the marker between them is set apart.
    expect(arcs('oneHue')).toEqual([THEME.dark.danger, withAlpha(THEME.dark.danger, INK_LEVEL.faceTrack)])
    expect(arcs('colour')).not.toEqual(arcs('oneHue'))
  })

  it('the brighter track belongs to a marker that is drawn: with no value, or an end missing, it is the lower one', () => {
    for (const lost of ['temperature', 'temperatureMax']) {
      cleanup()
      const readings = new Map([...station].filter(([path]) => path !== `7 weather-station ${lost}`))
      const drawn = buildPreviewContent(stationGauge(), readings, byPath)
      const { container } = render(React.createElement(ThemeProvider, null, React.createElement(WidgetFamilyPreview, { place: 'watch', family: 'accessoryCircular', content: drawn, look: 'oneHue' })))
      const track = [...container.querySelectorAll('path')].map((path) => path.getAttribute('stroke'))
      expect(track, lost).toEqual([withAlpha(THEME.dark.danger, INK_LEVEL.faceShade)])
    }
  })
})
