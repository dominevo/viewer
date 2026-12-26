/**
 * How many values a slot takes (planning#1653): as many as its drawing shows, counted in the drawing itself, so nobody can
 * pick a value that would never be seen.
 */
import { describe, expect, it } from 'vitest'

import { WIDGET_FAMILIES, WIDGET_PLACES, formatsOf, type WidgetFamily } from '../create-flow.js'
import { everyFormat, titledList } from '../fixtures/designer-fixtures.js'
import { mostValues, stylesFor, typesFor } from '../slot-styles.js'
import { designFromDraft, draftFromRaw, newDraft, withSlot, type WidgetDraft } from '../widget-draft.js'

const list = (family: WidgetFamily, variant: 'rows' | 'grid' = 'rows', title = ''): Pick<WidgetDraft, 'families' | 'type' | 'variant' | 'title'> => ({ families: [family], type: 'list', variant, title })

describe('the most values of a slot', () => {
  it('is what a list draws there', () => {
    expect(mostValues(list('accessoryInline'))).toBe(2)
    expect(mostValues(list('accessoryRectangular'))).toBe(3)
    expect(mostValues(list('accessoryRectangular', 'rows', 'Garden'))).toBe(2)
    expect(mostValues(list('accessoryRectangular', 'rows', '  '))).toBe(3)
    expect(mostValues(list('accessoryRectangular', 'grid', 'Garden'))).toBe(4)
    expect(mostValues(list('small'))).toBe(3)
    expect(mostValues(list('small', 'grid'))).toBe(4)
    expect(mostValues(list('medium', 'rows', 'Garden'))).toBe(4)
  })

  it('is one for every other type, in every slot', () => {
    for (const family of WIDGET_FAMILIES) {
      for (const type of typesFor([family]).filter((id) => id !== 'list')) {
        for (const variant of stylesFor(type, [family])) expect(mostValues({ families: [family], type, variant, title: '' }), `${family} ${type} ${variant}`).toBe(1)
      }
    }
  })

  it('is the most one of its formats draws for a widget saved with several', () => {
    expect(mostValues(everyFormat({ ...titledList(), title: '' }))).toBe(3)
  })
})

describe('the values of a list', () => {
  const SLOTS = WIDGET_PLACES.flatMap((place) => formatsOf(place).filter((family) => typesFor([family]).includes('list')).map((family) => [place, family] as const))

  it.each(SLOTS)('picking %s %s keeps the ones it draws, all of them drawn', (place, family) => {
    for (const variant of ['rows', 'grid'] as const) {
      for (const title of ['', 'Garden and balcony']) {
        const placed = withSlot({ ...titledList(), variant, title }, place, family)
        const tree = JSON.stringify(designFromDraft(placed).sizes[family])
        expect(placed.bindings.length).toBe(mostValues(placed))
        for (const key of ['a', 'b', 'c', 'd'].slice(0, placed.bindings.length)) expect(tree, `${variant} ${title} ${key}`).toMatch(new RegExp(`"${key}[."]`))
      }
    }
  })

  it('a widget saved with more than its slot draws keeps them all', () => {
    const saved: WidgetDraft = { ...newDraft('w1', 'watch', 'list'), families: ['accessoryInline'], name: 'Garden', bindings: titledList().bindings }
    const design = designFromDraft(saved)
    expect(design.sources).toHaveLength(4)
    const read = draftFromRaw(design)
    expect(read?.bindings).toHaveLength(4)
    expect(read === null ? null : designFromDraft(read)).toEqual(design)
  })
})
