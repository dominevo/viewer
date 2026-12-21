import { describe, expect, it } from 'vitest'

import { iconKeyForDeviceType } from '../../../accessories/accessory-icon-keys.js'
import {
  DEFAULT_ICON_KEY,
  NO_READING,
  buildPreviewContent,
  defaultIconKeyFor,
  designIconKey,
  splitReading,
  visibleRows,
} from '../preview-content.js'
import { bindingKey } from '../widget-readings.js'
import { newDraft, type WidgetDraft } from '../widget-draft.js'

const binding = { key: 'main', deviceId: 1, cap: 'sensor', path: 'v' } as const
const readings = (text: string | null) => new Map([[bindingKey(binding), text]])
const draft = (patch: Partial<WidgetDraft>): WidgetDraft => ({ ...newDraft('w'), name: 'Tank', bindings: [binding], ...patch })

describe('designIconKey (the list row uses the editor fallback)', () => {
  it('prefers the design pick, then the first device type icon, and only then the neutral circle', () => {
    expect(designIconKey('bell', 'climate')).toBe('bell')
    expect(designIconKey(null, 'climate')).toBe(iconKeyForDeviceType('climate'))
    expect(designIconKey(null, 'climate')).not.toBe(DEFAULT_ICON_KEY)
    expect(designIconKey(undefined, undefined)).toBe(DEFAULT_ICON_KEY)
    expect(defaultIconKeyFor('climate')).toBe(iconKeyForDeviceType('climate'))
  })
})

describe('splitReading', () => {
  it('splits the number and the unit, and applies the decimals to the number only', () => {
    expect(splitReading('21.456 °C', 1)).toEqual({ number: '21.5', unit: '°C', value: 21.456 })
    expect(splitReading('21.456 °C', null).number).toBe('21.456')
  })

  it('shows a dash where there is no reading, and a state word whole', () => {
    expect(splitReading(null, 2).number).toBe(NO_READING)
    expect(splitReading('Locked', 2)).toEqual({ number: 'Locked', unit: null, value: null })
  })
})

describe('buildPreviewContent', () => {
  it('fills a gauge by where the reading sits between the ends', () => {
    const content = buildPreviewContent(
      draft({ type: 'gauge', variant: 'arc', rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '200' } }),
      readings('50 %'),
      bindingKey,
    )
    expect(content.fraction).toBe(0.25)
    expect(content.unit).toBe('%')
  })

  it('draws no arc without a range or a reading', () => {
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc' }), readings('50 %'), bindingKey).fraction).toBeNull()
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc', rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '9' } }), readings(null), bindingKey).fraction).toBeNull()
  })

  it('gives each row of a several-values widget its caption and only what the family has room for', () => {
    const rows = [1, 2, 3, 4].map((deviceId) => ({ key: 'main', deviceId, label: `r${String(deviceId)}` }))
    const content = buildPreviewContent(draft({ type: 'list', variant: 'rows', bindings: rows }), new Map(), bindingKey)
    expect(content.rows.map((r) => r.caption)).toEqual(['r1', 'r2', 'r3', 'r4'])
    expect(visibleRows(content, 'small')).toHaveLength(3)
    expect(visibleRows(content, 'accessoryInline')).toHaveLength(2)
    expect(visibleRows(content, 'accessoryCircular')).toHaveLength(1)
  })

  it('titles with the name, falls back to the neutral icon and the accent role, and shows nothing for a camera', () => {
    const plain = buildPreviewContent(draft({}), readings('1'), bindingKey)
    expect(plain).toMatchObject({ title: 'Tank', iconKey: 'circle', role: 'primary' })
    expect(buildPreviewContent(draft({ color: 'warning', icon: 'sun' as never }), readings('1'), bindingKey)).toMatchObject({ role: 'warning', iconKey: 'sun' })
    expect(buildPreviewContent(draft({ type: 'camera', variant: 'picture' }), readings('1'), bindingKey)).toMatchObject({ isSnapshot: true, headline: NO_READING })
  })
})

describe('buildPreviewContent carries the draft gauge scale', () => {
  const scale = { mode: 'gradient', from: 'success', mid: null, to: 'danger' } as const
  it('a gauge with a scale hands it to the preview, without a mid role when it has none', () => {
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc', scale }), readings('50'), () => 'main').scale).toEqual({ mode: 'gradient', from: 'success', to: 'danger' })
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc', scale: { ...scale, mid: 'warning' } }), readings('50'), () => 'main').scale).toEqual({ mode: 'gradient', from: 'success', mid: 'warning', to: 'danger' })
  })
  it('the single look colour, zones and non-gauges carry none', () => {
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc' }), readings('50'), () => 'main').scale).toBeUndefined()
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'zones', scale }), readings('50'), () => 'main').scale).toBeUndefined()
    expect(buildPreviewContent(draft({ type: 'value', variant: 'number', scale }), readings('50'), () => 'main').scale).toBeUndefined()
  })
})
