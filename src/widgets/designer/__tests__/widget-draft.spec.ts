import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WidgetDesignSchema } from '@dominevo/types/client'
import { WIDGET_PLACES, WIDGET_TYPES, type WidgetFamily, type WidgetPlace, type WidgetType, type WidgetVariant } from '../create-flow.js'
import { kindsOf, variantTrees } from '../widget-variant-trees.js'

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
  withPlace,
  withType,
  withVariant,
  type WidgetDraft,
} from '../widget-draft.js'

const bound = (draft: WidgetDraft, label?: string): WidgetDraft => ({
  ...draft,
  name: 'Tank',
  bindings: [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level', ...(label !== undefined ? { label } : {}) }],
})

describe('designFromDraft', () => {
  it('writes a v2 design with its place: sources, style and one tree per format of the place', () => {
    const design = designFromDraft({ ...bound(newDraft('w1')), unit: 'kWh', precision: 1, color: 'live', icon: 'gauge' })
    expect(WidgetDesignSchema.safeParse(design).success).toBe(true)
    expect(design.version).toBe(2)
    expect(design.place).toBe('home')
    expect(design.sources).toEqual([{ key: 'main', kind: 'device', deviceId: 7, cap: 'sensor', path: 'level', format: { unit: 'kWh', precision: 1 } }])
    expect(design.style).toEqual({ colorRole: 'live', icon: 'gauge' })
    expect(Object.keys(design.sizes).sort()).toEqual([...design.families].sort())
    expect(design).not.toHaveProperty('template')
    expect(design).not.toHaveProperty('bindings')
  })

  it.each(WIDGET_PLACES.flatMap((place) => WIDGET_TYPES.map((type) => [place, type] as const)))('every %s %s design is written with its place and a tree for each of its formats', (place, type) => {
    if (place !== 'home' && type === 'camera') return
    const design = designFromDraft({ ...bound(newDraft('w1', place, type)), bindings: [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level' }] })
    expect(design.place).toBe(place)
    expect(design.families.length).toBeGreaterThan(0)
    expect(Object.keys(design.sizes)).toHaveLength(design.families.length)
  })

  it('carries every format of the place', () => {
    expect(designFromDraft(bound(newDraft('w1', 'lock'))).families).toEqual(['accessoryCircular', 'accessoryRectangular', 'accessoryInline'])
    expect(designFromDraft({ ...bound(newDraft('w1', 'watch')) }).families).toContain('accessoryCorner')
  })

  it('writes a camera as a camera source with no look and no format, on the Home Screen', () => {
    const design = designFromDraft({ ...bound(newDraft('w1', 'home', 'camera')), color: 'live', unit: 'W' })
    expect(design.sources).toEqual([{ key: 'cam', kind: 'camera', deviceId: 7 }])
    expect(design.style).toBeUndefined()
    expect(design.families).toEqual(['small', 'medium'])
    expect(design.sizes.small).toEqual({ kind: 'column', children: [{ kind: 'image', bind: 'cam' }] })
  })

  it('writes the gauge ends: a fixed number and a device value as a second source', () => {
    const draft: WidgetDraft = {
      ...bound(newDraft('w1', 'home', 'gauge')),
      rangeMin: { kind: 'fixed', text: '0,5' },
      rangeMax: { kind: 'device', binding: { key: 'x', deviceId: 9, cap: 'sensor', path: 'cap' } },
    }
    const design = designFromDraft(draft)
    expect(design.sources[0]).toMatchObject({ key: 'main', range: { min: { kind: 'fixed', value: 0.5 }, max: { kind: 'source', key: 'max' } } })
    expect(design.sources[1]).toEqual({ key: 'max', kind: 'device', deviceId: 9, cap: 'sensor', path: 'cap' })
  })

  it('keeps the caption of a row, at most four rows, one value per row in the medium tree', () => {
    const rows = [1, 2, 3, 4, 5].map((deviceId) => ({ key: 'main', deviceId, label: `r${String(deviceId)}` }))
    const design = designFromDraft({ ...newDraft('w1', 'home', 'list'), name: 'M', bindings: rows })
    expect(design.sources.map((s) => s.label)).toEqual(['r1', 'r2', 'r3', 'r4'])
    expect(design.sources.map((s) => s.key)).toEqual(['a', 'b', 'c', 'd'])
    expect([...kindsOf(design.sizes.medium)]).toContain('value')
    expect(JSON.stringify(design.sizes.medium).match(/"bind":"[a-d]"/g)).toHaveLength(4)
  })

  it('writes the zones, the trend window and the colour scale', () => {
    const zones: WidgetDraft = {
      ...bound(newDraft('w1', 'home', 'gauge')),
      variant: 'zones',
      zones: [{ kind: 'fixed', text: '30' }, { kind: 'device', binding: { key: 'z', deviceId: 9, cap: 'sensor', path: 'cap' } }],
    }
    const on = designFromDraft(zones)
    expect(on.sources[0]).toMatchObject({ range: { zones: [{ kind: 'fixed', value: 30 }, { kind: 'source', key: 'z1' }] } })
    expect(on.sources.map((s) => s.key)).toEqual(['main', 'z1'])

    const scaled: WidgetDraft = { ...bound(newDraft('w1', 'home', 'gauge')), scale: { mode: 'gradient', from: 'success', mid: 'warning', to: 'danger' } }
    expect(JSON.stringify(designFromDraft(scaled).sizes.small)).toContain('"scale":{"mode":"gradient","from":"success","to":"danger","mid":"warning"}')

    const trend: WidgetDraft = { ...bound(newDraft('w1', 'home', 'value')), variant: 'trend', trendWindow: '1h' }
    expect(designFromDraft(trend).sources[0]).toMatchObject({ trendWindow: '1h' })
    expect(designFromDraft({ ...trend, variant: 'number' }).sources[0]).not.toHaveProperty('trendWindow')
  })
})

// The designer's other trees are compared, and decoded in Swift, through `widget-native-fixtures.spec.ts`.
describe('the variant trees match the hub presets Swift decodes', () => {
  const IOS = join(__dirname, '../../../../modules/push-kit/ios/Tests/Fixtures/presets')
  const fixture = (name: string): { sizes: Record<string, unknown> } => JSON.parse(readFileSync(join(IOS, `${name}.json`), 'utf8'))
  const options = { keys: ['main'], scale: null, coloured: false, units: { value: true, range: false }, icon: false, today: false, title: '' } as const
  /** The presets predate the arc marker; the designer writes it on every arc, so the fixture gains it. */
  const withMarker = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(withMarker)
    if (typeof node !== 'object' || node === null) return node
    const mapped = Object.fromEntries(Object.entries(node).map(([key, child]) => [key, withMarker(child)]))
    return 'kind' in mapped && mapped.kind === 'gauge' && mapped.style === 'ring' ? { ...mapped, marker: true } : mapped
  }

  it.each([
    ['device-state', 'control', 'state', 'home', 'small'],
    ['device-state', 'control', 'state', 'lock', 'accessoryRectangular'],
    ['gauge', 'gauge', 'arc', 'lock', 'accessoryCircular'],
    ['camera-snapshot', 'camera', 'picture', 'home', 'small'],
  ] as const)('%s / %s / %s / %s', (name, type, variant, place, family: WidgetFamily) => {
    const trees = variantTrees(place satisfies WidgetPlace, type satisfies WidgetType, variant, options)
    expect(trees[family]).toEqual(withMarker(fixture(name).sizes[family]))
  })
})

describe('the fill of the arc', () => {
  const ring = (draft: WidgetDraft): unknown => JSON.stringify(designFromDraft(draft).sizes)
  const filled: WidgetDraft = { ...newDraft('w1', 'watch', 'gauge'), bindings: [{ key: 'main', deviceId: 1 }] }

  it('is up to the value unless the person says otherwise, and both choices are read back', () => {
    expect(filled.ringFill).toBe('value')
    expect(ring(filled)).toContain('"bind":"main","style":"ring"')
    expect(draftFromRaw(designFromDraft(filled))?.ringFill).toBe('value')
    const all: WidgetDraft = { ...filled, ringFill: 'all' }
    expect(ring(all)).toContain('"bind":"main.range","style":"ring"')
    expect(ring(all)).not.toContain('"bind":"main","style":"ring"')
    expect(draftFromRaw(designFromDraft(all))).toMatchObject({ variant: 'arc', ringFill: 'all' })
  })

  it('belongs to the arc alone: every other gauge is written as before', () => {
    for (const variant of ['full', 'bar', 'zones', 'stack'] as const) {
      expect(ring({ ...filled, variant, ringFill: 'all' }), variant).toBe(ring({ ...filled, variant }))
    }
  })
})

describe('the units of a design', () => {
  const shapes = [['value', 'number'], ['value', 'trend'], ['gauge', 'arc'], ['gauge', 'full'], ['gauge', 'bar'], ['gauge', 'stack'], ['line', 'area'], ['list', 'rows'], ['list', 'grid']] as const
  const draftOf = (place: WidgetPlace, type: WidgetType, variant: WidgetVariant): WidgetDraft => ({
    ...withVariant(bound(newDraft('w1', place, type)), variant),
    rangeMin: { kind: 'fixed', text: '0' },
    rangeMax: { kind: 'fixed', text: '40' },
  })

  it.each(WIDGET_PLACES.flatMap((place) => shapes.map(([type, variant]) => [place, type, variant] as const)))('%s %s %s: both flags survive a save, and no unit is written when off', (place, type, variant) => {
    for (const showUnit of [true, false]) {
      for (const showRangeUnit of type === 'gauge' ? [true, false] : [false]) {
        const draft = { ...draftOf(place, type, variant), showUnit, showRangeUnit }
        const design = designFromDraft(draft)
        expect(draftFromRaw(design)).toMatchObject({ type, variant, showUnit, showRangeUnit })
        const written = JSON.stringify(design.sizes)
        if (!showUnit) expect(written).not.toMatch(/"kind":"value"|\.text"|\.unit"/)
        expect(/\.minText"|\.rangeText"/.test(written)).toBe(showRangeUnit)
      }
    }
  })
})

describe('draftFromRaw', () => {
  const shapes = [
    ['value', 'number'],
    ['value', 'trend'],
    ['gauge', 'arc'],
    ['gauge', 'bar'],
    ['gauge', 'full'],
    ['gauge', 'zones'],
    ['gauge', 'stack'],
    ['line', 'line'],
    ['line', 'area'],
    ['line', 'extremes'],
    ['line', 'bars'],
    ['control', 'state'],
    ['camera', 'picture'],
    ['list', 'rows'],
    ['list', 'grid'],
  ] as const

  const draftOf = (place: WidgetPlace, type: WidgetType, variant: string): WidgetDraft => {
    const base: WidgetDraft = { ...newDraft('w1', place, type), variant: variant as WidgetDraft['variant'], name: 'Tank', tap: 'open-app' }
    const rows = [{ key: 'main', deviceId: 7, cap: 'sensor', path: 'level' }]
    if (type === 'list') return { ...base, bindings: [{ ...rows[0]!, label: 'Tank' }, { key: 'main', deviceId: 8 }] }
    if (type === 'camera') return { ...base, bindings: [{ key: 'main', deviceId: 7 }] }
    if (type === 'gauge')
      return {
        ...base,
        bindings: rows,
        unit: '%',
        precision: 0,
        rangeMin: { kind: 'fixed', text: '0' },
        rangeMax: { kind: 'device', binding: { key: 'max', deviceId: 9, cap: 'sensor', path: 'cap' } },
        zones: variant === 'zones' ? [{ kind: 'fixed', text: '30' }, { kind: 'fixed', text: '70' }] : [],
        scale: variant === 'zones' || variant === 'stack' ? { mode: 'single' } : { mode: 'value', from: 'success', mid: null, to: 'danger' },
      }
    return { ...base, bindings: rows, trendWindow: variant === 'trend' || type === 'line' ? '1h' : base.trendWindow, color: 'live' }
  }

  it.each(shapes.flatMap(([type, variant]) => WIDGET_PLACES.filter((place) => place === 'home' || type !== 'camera').map((place) => [place, type, variant] as const)))('round trips a %s %s %s draft', (place, type, variant) => {
    const draft = draftOf(place, type, variant)
    const back = draftFromRaw(designFromDraft(draft))
    expect(back).not.toBeNull()
    expect(sameDraft(back as WidgetDraft, draft)).toBe(true)
  })

  it('drops a design without a place: there is no migration', () => {
    const { place: _place, ...legacy } = designFromDraft(bound(newDraft('w1')))
    expect(draftFromRaw(legacy)).toBeNull()
    expect(draftFromRaw({ ...legacy, place: 'garage' })).toBeNull()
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
    expect(validateDraft({ ...newDraft('w1', 'home', 'camera'), name: 'C' }).value).toBe('cameraRequired')
  })

  it('judges a gauge range: a number, a picked device, an order', () => {
    const base: WidgetDraft = bound(newDraft('w1', 'home', 'gauge'))
    expect(validateDraft({ ...base, rangeMin: { kind: 'fixed', text: 'abc' } }).rangeMin).toBe('numberInvalid')
    expect(validateDraft({ ...base, rangeMax: { kind: 'device', binding: null } }).rangeMax).toBe('deviceRequired')
    expect(validateDraft({ ...base, rangeMin: { kind: 'fixed', text: '10' }, rangeMax: { kind: 'fixed', text: '10' } }).rangeMax).toBe('rangeOrder')
    expect(validateDraft({ ...base, rangeMin: { kind: 'fixed', text: '' }, rangeMax: { kind: 'fixed', text: '' } })).toEqual({})
  })

  it('judges the zone thresholds: each needs a number or a device, in rising order', () => {
    const base: WidgetDraft = withVariant(bound(newDraft('w1', 'home', 'gauge')), 'zones')
    expect(validateDraft(base).zone0).toBe('numberRequired')
    expect(validateDraft({ ...base, zones: [{ kind: 'fixed', text: '50' }] })).toEqual({})
    expect(validateDraft({ ...base, zones: [{ kind: 'fixed', text: '50' }, { kind: 'fixed', text: '20' }] }).zone1).toBe('zoneOrder')
    expect(validateDraft({ ...base, zones: [{ kind: 'fixed', text: '50' }, { kind: 'device', binding: null }] }).zone1).toBe('deviceRequired')
  })
})

describe('changing the draft', () => {
  it('a new type resets what belonged to the old one; the same type keeps everything', () => {
    const list = { ...bound(newDraft('w1', 'home', 'list')), bindings: [{ key: 'main', deviceId: 1 }, { key: 'main', deviceId: 2 }], tap: 'primary-action' as const }
    expect(withType(list, 'list')).toBe(list)
    const value = withType(list, 'value')
    expect(value.bindings).toHaveLength(0)
    expect(value.name).toBe('Tank')
    expect(value.tap).toBe('open-device')
  })

  it('a new place keeps the type and the values', () => {
    const draft = bound(newDraft('w1', 'lock', 'gauge'))
    expect(withPlace(draft, 'watch')).toEqual({ ...draft, place: 'watch' })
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
