/**
 * One design, one slot (planning#1653): what a new widget writes, how it is read back, what a widget saved with several
 * formats keeps, and a copy for another slot.
 */
import { describe, expect, it } from 'vitest'
import { WidgetDesignSchema } from '@dominevo/types/client'

import { FAMILIES_OF_PLACE, WIDGET_PLACES, formatsOf, type WidgetFamily, type WidgetPlace } from '../create-flow.js'
import { stylesFor, typesFor } from '../slot-styles.js'
import { copyOf, designFromDraft, draftFromRaw, newDraft, sameDraft, withSlot, withType, withVariant, type WidgetDraft } from '../widget-draft.js'

const SLOTS = WIDGET_PLACES.flatMap((place) => FAMILIES_OF_PLACE[place].map((family) => [place, family] as const))

const MAIN = { key: 'main', deviceId: 7, cap: 'sensor', path: 'level' } as const
const slotDraft = (place: WidgetPlace, family: WidgetFamily): WidgetDraft => ({ ...withSlot(newDraft('w1'), place, family), name: 'Tank' })
const everyStyle = (place: WidgetPlace, family: WidgetFamily): readonly WidgetDraft[] =>
  typesFor([family]).flatMap((type) =>
    stylesFor(type, [family]).map((variant) => {
      const draft = withVariant({ ...withType(slotDraft(place, family), type), bindings: [type === 'camera' ? { key: 'main', deviceId: 7 } : MAIN] }, variant)
      return variant === 'zones' ? { ...draft, rangeMin: { kind: 'fixed', text: '0' }, rangeMax: { kind: 'fixed', text: '9' }, zones: [{ kind: 'fixed', text: '3' }] } : draft
    }),
  )

describe('a new widget', () => {
  it.each(SLOTS)('%s %s is offered in that format alone', (place, family) => {
    for (const draft of everyStyle(place, family)) {
      const design = designFromDraft(draft)
      expect(design.families).toEqual([family])
      expect(design.sizes[family]).toBeDefined()
      expect(WidgetDesignSchema.parse(design)).toEqual(design)
    }
  })

  it.each(SLOTS)('%s %s reads back every style it offers, with and without the unit', (place, family) => {
    for (const draft of everyStyle(place, family)) {
      const on = draft.type !== 'camera' && draft.type !== 'control'
      for (const showUnit of on ? [false, true] : [false]) {
        const written = { ...draft, showUnit }
        const back = draftFromRaw(designFromDraft(written))
        expect(back, `${draft.type} ${draft.variant}`).not.toBeNull()
        expect(back !== null && sameDraft(back, written), `${draft.type} ${draft.variant} ${String(showUnit)}`).toBe(true)
      }
    }
  })

  // The native faces read the trend, the chart and the unit of a round slot from the design's other trees.
  it('for a round slot also holds the wide tree the face reads its trend from, and offers it nowhere', () => {
    const trend = designFromDraft({ ...withVariant(slotDraft('watch', 'accessoryCircular'), 'trend'), bindings: [MAIN] })
    expect(trend.families).toEqual(['accessoryCircular'])
    expect(JSON.stringify(trend.sizes.accessoryRectangular)).toContain('main.trendIcon')
    expect(Object.keys(designFromDraft({ ...slotDraft('watch', 'accessoryRectangular'), bindings: [MAIN] }).sizes)).toEqual(['accessoryRectangular'])
  })

  it('writes the number alone until the person asks for the unit: no unit bind in any style of any slot', () => {
    for (const [place, family] of SLOTS) {
      for (const draft of everyStyle(place, family).filter(({ type }) => type !== 'control')) {
        expect(JSON.stringify(designFromDraft(draft).sizes), `${place} ${family} ${draft.type} ${draft.variant}`).not.toMatch(/"kind":"value"|\.text"|\.unit"|\.minText"|\.maxText"|\.rangeText"|"main\.trend"/)
      }
    }
  })
})

describe('picking a slot', () => {
  it('keeps the values and the style that still fit', () => {
    const draft = { ...withType(newDraft('w1'), 'gauge'), bindings: [MAIN], name: 'Tank' }
    const round = withSlot(withVariant(draft, 'full'), 'watch', 'accessoryCircular')
    expect(round).toMatchObject({ place: 'watch', families: ['accessoryCircular'], type: 'gauge', variant: 'full', bindings: [MAIN] })
  })

  it('takes the first style of the slot for one it cannot draw, and a plain value for a type it cannot', () => {
    const gauge = { ...withVariant(withType(newDraft('w1'), 'gauge'), 'bar'), bindings: [MAIN] }
    expect(withSlot(gauge, 'watch', 'accessoryCircular').variant).toBe('arc')
    expect(withSlot(gauge, 'lock', 'accessoryInline').type).toBe('value')
  })

  it("drops the day's row and the title where there is no room for them", () => {
    expect(withSlot({ ...newDraft('w1'), showToday: true }, 'watch', 'accessoryCorner').showToday).toBe(false)
    expect(withSlot({ ...withType(newDraft('w1'), 'list'), title: 'Garden' }, 'lock', 'accessoryInline').title).toBe('')
  })
})

describe('a widget saved with several formats', () => {
  const saved = (place: WidgetPlace): WidgetDraft => ({ ...newDraft('w1', place, 'gauge'), name: 'Tank', bindings: [MAIN], families: formatsOf(place), showUnit: true })

  it.each(WIDGET_PLACES)('%s keeps every format through an edit', (place) => {
    const stored = designFromDraft(saved(place))
    const back = draftFromRaw(stored)
    expect(back?.families).toHaveLength(FAMILIES_OF_PLACE[place].length)
    expect(back === null ? null : designFromDraft(back)).toEqual(stored)
  })

  it('keeps the unit it writes on the value alone, as it was saved', () => {
    expect(draftFromRaw(designFromDraft(saved('home')))).toMatchObject({ showUnit: true, showRangeUnit: false })
  })
})

describe('a copy', () => {
  it('has its own id and a name that can be told apart where a face lists them', () => {
    const draft = { ...newDraft('w1'), name: 'Tank' }
    expect(copyOf(draft, 'w2', ['Tank'])).toEqual({ ...draft, id: 'w2', name: 'Tank 2' })
    expect(copyOf({ ...draft, name: 'Tank 2' }, 'w3', ['Tank', 'Tank 2']).name).toBe('Tank 3')
    expect(copyOf({ ...draft, name: 'Room 4' }, 'w3', ['Room 4']).name).toBe('Room 4 2')
    expect(copyOf({ ...draft, name: 'x'.repeat(80) }, 'w3', ['x'.repeat(80)]).name).toHaveLength(80)
  })
})
