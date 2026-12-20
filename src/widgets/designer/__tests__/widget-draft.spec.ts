import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WidgetDesignSchema } from '@dominevo/types/client'
import { kindsOf, treesFor } from '../widget-preset-trees.js'

import {
  designFromDraft,
  designIdsOf,
  draftFromRaw,
  listWithDesign,
  listWithout,
  newDesignId,
  newDraft,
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
  it('writes a v2 design: sources, style and one tree per family', () => {
    const design = designFromDraft({ ...bound(newDraft('w1')), template: 'value', unit: 'kWh', precision: 1, color: 'live', icon: 'gauge' as never })
    expect(WidgetDesignSchema.safeParse(design).success).toBe(true)
    expect(design.version).toBe(2)
    expect(design.sources).toEqual([{ key: 'main', kind: 'device', deviceId: 7, cap: 'sensor', path: 'level', format: { unit: 'kWh', precision: 1 } }])
    expect(design.style).toEqual({ colorRole: 'live', icon: 'gauge' })
    expect(Object.keys(design.sizes).sort()).toEqual([...design.families].sort())
    expect(design).not.toHaveProperty('template')
    expect(design).not.toHaveProperty('bindings')
  })

  it('offers a design in every family its template fits, a tree each, never the corner', () => {
    expect(designFromDraft({ ...bound(newDraft('w1')), template: 'camera-snapshot' }).families).toEqual(['small', 'medium'])
    const families = designFromDraft({ ...bound(newDraft('w1')), template: 'gauge' }).families
    expect(families).not.toContain('accessoryCorner')
    expect(families).toContain('accessoryCircular')
  })

  it('writes a camera as a camera source with no look and no format', () => {
    const design = designFromDraft({ ...bound(newDraft('w1')), template: 'camera-snapshot', color: 'live', unit: 'W' })
    expect(design.sources).toEqual([{ key: 'cam', kind: 'camera', deviceId: 7 }])
    expect(design.style).toBeUndefined()
    expect(design.sizes.small).toEqual({ kind: 'column', children: [{ kind: 'image', bind: 'cam' }] })
  })

  it('writes the gauge ends: a fixed number and a device value as a second source', () => {
    const draft: WidgetDraft = {
      ...bound(newDraft('w1')),
      template: 'gauge',
      rangeMin: { kind: 'fixed', text: '0,5' },
      rangeMax: { kind: 'device', binding: { key: 'x', deviceId: 9, cap: 'sensor', path: 'cap' } },
    }
    const design = designFromDraft(draft)
    expect(design.sources[0]).toMatchObject({ key: 'main', range: { min: { kind: 'fixed', value: 0.5 }, max: { kind: 'source', key: 'max' } } })
    expect(design.sources[1]).toEqual({ key: 'max', kind: 'device', deviceId: 9, cap: 'sensor', path: 'cap' })
  })

  it('keeps the caption of a row, at most four rows, one value per row in the medium tree', () => {
    const rows = [1, 2, 3, 4, 5].map((deviceId) => ({ key: 'main', deviceId, label: `r${String(deviceId)}` }))
    const design = designFromDraft({ ...newDraft('w1'), name: 'M', template: 'multi', bindings: rows })
    expect(design.sources.map((s) => ('label' in s ? s.label : undefined))).toEqual(['r1', 'r2', 'r3', 'r4'])
    expect(design.sources.map((s) => s.key)).toEqual(['a', 'b', 'c', 'd'])
    expect([...kindsOf(design.sizes.medium)]).toContain('value')
    expect(JSON.stringify(design.sizes.medium).match(/"bind":"[a-d]"/g)).toHaveLength(4)
  })
})

describe('the preset trees match the fixtures Swift decodes', () => {
  const IOS = join(__dirname, '../../../../modules/push-kit/ios/Tests/Fixtures/presets')
  const fixture = (name: string): { sizes: Record<string, unknown> } => JSON.parse(readFileSync(join(IOS, `${name}.json`), 'utf8'))

  it.each([
    ['device-state', 'small'],
    ['device-state', 'accessoryRectangular'],
    ['value', 'small'],
    ['value', 'accessoryCircular'],
    ['gauge', 'small'],
    ['gauge', 'accessoryCircular'],
    ['camera-snapshot', 'small'],
  ] as const)('%s / %s', (template, family) => {
    expect(treesFor(template, ['main'])[family]).toEqual(fixture(template).sizes[family])
  })
})

describe('draftFromRaw', () => {
  const templates = ['device-state', 'value', 'gauge', 'multi', 'camera-snapshot'] as const

  it.each(templates)('round trips a %s draft', (template) => {
    const rows = [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level', ...(template === 'multi' ? { label: 'Tank' } : {}) }]
    const base: WidgetDraft = { ...newDraft('w1'), name: 'Tank', template, bindings: template === 'multi' ? [...rows, { key: 'main', deviceId: 8 }] : rows, tap: 'open-app' }
    const draft: WidgetDraft =
      template === 'gauge'
        ? { ...base, unit: '%', precision: 0, rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'device', binding: { key: 'max', deviceId: 9, cap: 'sensor', path: 'cap' } } }
        : template === 'camera-snapshot'
          ? { ...base, bindings: [{ key: 'main', deviceId: 7 }] }
          : { ...base, color: 'live' }
    const back = draftFromRaw(designFromDraft(draft))
    expect(back).not.toBeNull()
    expect(back).toEqual(draft)
  })

  it('cannot read what this build does not know: another version, a source kind it did not write', () => {
    expect(draftFromRaw({ version: 1, id: 'x' })).toBeNull()
    const design = designFromDraft(bound(newDraft('w1')))
    expect(draftFromRaw({ ...design, sources: [{ key: 'cal', kind: 'calendar' }] })).toBeNull()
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
