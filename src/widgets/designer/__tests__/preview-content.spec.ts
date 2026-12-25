import { describe, expect, it } from 'vitest'

import { iconKeyForDeviceType } from '../../../accessories/accessory-icon-keys.js'
import {
  DEFAULT_ICON_KEY,
  NO_READING,
  buildPreviewContent,
  defaultIconKeyFor,
  designIconKey,
  previewShows,
  previewText,
  splitReading,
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
    expect(content.values.get('main')?.unit).toBe('%')
  })

  it('draws no arc without a range or a reading', () => {
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc' }), readings('50 %'), bindingKey).fraction).toBeNull()
    expect(buildPreviewContent(draft({ type: 'gauge', variant: 'arc', rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '9' } }), readings(null), bindingKey).fraction).toBeNull()
  })

  it('answers a list by the key each row binds', () => {
    const rows = [1, 2].map((deviceId) => ({ key: 'main', deviceId, label: `r${String(deviceId)}` }))
    const content = buildPreviewContent(draft({ type: 'list', variant: 'rows', bindings: rows }), new Map([[bindingKey(rows[1]!), '3 W']]), bindingKey)
    expect(['a.label', 'a.text', 'b.label', 'b.text'].map((bind) => previewText(content, bind))).toEqual(['r1', NO_READING, 'r2', '3\u00A0W'])
  })

  it('titles with the name, falls back to the neutral icon and the accent role', () => {
    const plain = buildPreviewContent(draft({}), readings('1'), bindingKey)
    expect(plain).toMatchObject({ title: 'Tank', iconKey: 'circle', role: 'primary' })
    expect(buildPreviewContent(draft({ color: 'warning', icon: 'sun' }), readings('1'), bindingKey)).toMatchObject({ role: 'warning', iconKey: 'sun' })
    expect(previewText(buildPreviewContent(draft({ name: ' ' }), readings('1'), bindingKey), 'design.name')).toBe(NO_READING)
  })

  it('writes the ends the way the widget does: no zeros that say nothing, a unit only where the tree asks for one', () => {
    const content = buildPreviewContent(
      draft({ type: 'gauge', variant: 'stack', precision: 1, rangeMin: { kind: 'fixed', text: '5' }, rangeMax: { kind: 'fixed', text: '20.25' } }),
      readings('12.5 °C'),
      bindingKey,
    )
    const read = (field: string): string => previewText(content, `main.${field}`)
    expect(['text', 'number', 'unit', 'min', 'max', 'minText', 'maxText', 'range', 'rangeText'].map(read)).toEqual(['12.5°C', '12.5', '°C', '5', '20.3', '5°C', '20.3°C', '5 – 20.3', '5 – 20.3°C'])
  })

  it('leaves an end with no answer empty, hides its row and the range, and fills nothing', () => {
    const content = buildPreviewContent(
      draft({ type: 'gauge', variant: 'stack', rangeMin: { kind: 'fixed', text: '5' }, rangeMax: { kind: 'device', binding: { key: 'max', deviceId: 9 } } }),
      readings('12.5 °C'),
      bindingKey,
    )
    expect(['max', 'maxText', 'range', 'rangeText'].map((field) => previewText(content, `main.${field}`))).toEqual(['', '', '', ''])
    expect(['main.hasMin', 'main.hasMax', 'main.hasRange', undefined].map((flag) => previewShows(content, flag))).toEqual([true, false, false, true])
    expect(content.fraction).toBeNull()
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
