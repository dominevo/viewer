import { describe, expect, it } from 'vitest'
import { WidgetDesignSchema } from '@dominevo/types/client'

import {
  designFromDraft,
  designIdsOf,
  draftFromRaw,
  listWithDesign,
  listWithout,
  newDesignId,
  newDraft,
  sameDraft,
  validateDraft,
  withTemplate,
  type WidgetDraft,
} from '../widget-draft.js'

const bound = (draft: WidgetDraft, label?: string): WidgetDraft => ({
  ...draft,
  name: 'Tank',
  bindings: [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level', ...(label !== undefined ? { label } : {}) }],
})

describe('designFromDraft', () => {
  it('writes a design the published schema accepts, every binding keyed main', () => {
    const design = designFromDraft({ ...bound(newDraft('w1')), template: 'value', unit: 'kWh', precision: 1, color: 'live', icon: 'gauge' as never })
    expect(WidgetDesignSchema.safeParse(design).success).toBe(true)
    expect(design.bindings.map((b) => b.key)).toEqual(['main'])
    expect(design.style).toEqual({ colorRole: 'live', icon: 'gauge' })
    expect(design.format).toEqual({ unit: 'kWh', precision: 1 })
  })

  it('offers a design in every family its template fits', () => {
    expect(designFromDraft({ ...bound(newDraft('w1')), template: 'camera-snapshot' }).families).toEqual(['small', 'medium'])
  })

  it('writes no look and no format for a camera picture', () => {
    const design = designFromDraft({ ...bound(newDraft('w1')), template: 'camera-snapshot', color: 'live', unit: 'W' })
    expect(design.style).toBeUndefined()
    expect(design.format).toBeUndefined()
  })

  it('writes the gauge ends: a fixed number and a device value', () => {
    const draft: WidgetDraft = {
      ...bound(newDraft('w1')),
      template: 'gauge',
      rangeMin: { kind: 'fixed', text: '0,5' },
      rangeMax: { kind: 'device', binding: { key: 'x', deviceId: 9, cap: 'sensor', path: 'cap' } },
    }
    expect(designFromDraft(draft).range).toEqual({
      min: { kind: 'fixed', value: 0.5 },
      max: { kind: 'device', binding: { key: 'max', deviceId: 9, cap: 'sensor', path: 'cap' } },
    })
  })

  it('keeps the caption of a row and at most four rows', () => {
    const rows = [1, 2, 3, 4, 5].map((deviceId) => ({ key: 'main', deviceId, label: `r${String(deviceId)}` }))
    const design = designFromDraft({ ...newDraft('w1'), name: 'M', template: 'multi', bindings: rows })
    expect(design.bindings.map((b) => b.label)).toEqual(['r1', 'r2', 'r3', 'r4'])
  })
})

describe('draftFromRaw', () => {
  it('round trips a draft', () => {
    const draft: WidgetDraft = { ...bound(newDraft('w1')), template: 'gauge', unit: '%', precision: 0, rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '100' }, tap: 'open-app' }
    const back = draftFromRaw(designFromDraft(draft))
    expect(back).not.toBeNull()
    expect(sameDraft(back as WidgetDraft, draft)).toBe(true)
  })

  it('reads the caption from the raw value, which the schema strips', () => {
    const raw = designFromDraft({ ...newDraft('w1'), name: 'M', template: 'multi', bindings: [{ key: 'main', deviceId: 1, label: 'Kitchen' }, { key: 'main', deviceId: 2 }] })
    expect(draftFromRaw(raw)?.bindings.map((b) => b.label)).toEqual(['Kitchen', undefined])
  })

  it('cannot read what this build does not know', () => {
    expect(draftFromRaw({ version: 2, id: 'x' })).toBeNull()
    expect(draftFromRaw({ ...designFromDraft(bound(newDraft('w1'))), template: 'sparkline' })).toBeNull()
  })
})

describe('validateDraft', () => {
  it('needs a name and a value', () => {
    expect(validateDraft(newDraft('w1'))).toEqual({ name: 'nameRequired', value: 'valueRequired' })
  })

  it('asks a camera picture for a camera', () => {
    expect(validateDraft({ ...newDraft('w1'), name: 'C', template: 'camera-snapshot' }).value).toBe('cameraRequired')
  })

  it('judges a gauge range: a number, a picked device, an order', () => {
    const base: WidgetDraft = { ...bound(newDraft('w1')), template: 'gauge' }
    expect(validateDraft({ ...base, rangeMin: { kind: 'fixed', text: 'abc' } }).rangeMin).toBe('numberInvalid')
    expect(validateDraft({ ...base, rangeMax: { kind: 'device', binding: null } }).rangeMax).toBe('deviceRequired')
    expect(validateDraft({ ...base, rangeMin: { kind: 'fixed', text: '10' }, rangeMax: { kind: 'fixed', text: '10' } }).rangeMax).toBe('rangeOrder')
    expect(validateDraft({ ...base, rangeMin: { kind: 'fixed', text: '' }, rangeMax: { kind: 'fixed', text: '' } })).toEqual({})
  })
})

describe('withTemplate', () => {
  it('keeps what still fits and drops the rest', () => {
    const multi = { ...bound(newDraft('w1')), template: 'multi' as const, bindings: [{ key: 'main', deviceId: 1 }, { key: 'main', deviceId: 2 }] }
    expect(withTemplate(multi, 'value').bindings).toHaveLength(1)
    expect(withTemplate({ ...multi, tap: 'primary-action' }, 'camera-snapshot').tap).toBe('open-camera-live')
    expect(withTemplate({ ...multi, tap: 'open-app' }, 'gauge').tap).toBe('open-app')
  })
})

describe('the list', () => {
  const unreadable = { version: 2, id: 'future', anything: true }
  const mine = designFromDraft(bound(newDraft('w1')))

  it('replaces one entry and leaves the others as they were', () => {
    const next = listWithDesign([unreadable, mine], { ...mine, name: 'Renamed' })
    expect(next[0]).toBe(unreadable)
    expect(next).toHaveLength(2)
  })

  it('appends a new design, and removes only the one asked', () => {
    expect(listWithDesign(undefined, mine)).toEqual([mine])
    expect(listWithout([unreadable, mine], 'w1')).toEqual([unreadable])
  })

  it('names a new design apart from the existing ids', () => {
    expect(designIdsOf([unreadable, mine])).toEqual(['future', 'w1'])
    const taken = newDesignId([], () => 0.5)
    expect(newDesignId([taken], () => 0.5)).not.toBe(taken)
  })
})
