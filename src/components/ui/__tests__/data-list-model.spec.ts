import { describe, expect, it } from 'vitest'
import {
  SEARCHABLE_OPTION_LIMIT,
  buildFacets,
  hasActiveFilter,
  isBooleanFilter,
  nextSortForColumn,
  sortButtonLabel,
  type KitTableFilter,
} from '../data-list-model.js'

const toggled: string[] = []
const labels = {
  negated: (l: string) => `Not ${l}`,
  searchPlaceholder: 'Search',
  onToggle: (f: string, v: string) => {
    toggled.push(`${f}:${v}`)
  },
}
const opt = (value: string, count = 1, selected = false) => ({ value, count, selected })

describe('buildFacets', () => {
  it('draws ONE facet per filter, however few the options (no inline chip per option)', () => {
    const filters: KitTableFilter[] = [
      { id: 'room', label: 'Room', options: [opt('Kitchen', 3), opt('Hall', 2, true)] },
      { id: 'type', label: 'Type', options: [opt('a'), opt('b')] },
    ]
    const facets = buildFacets(filters, labels)
    expect(facets.map((f) => f.label)).toEqual(['Room', 'Type'])
    expect(facets[0]).toMatchObject({ id: 'room', count: 1 })
  })

  it('puts every option, with its count, in the facet picker; a pick toggles the filter', () => {
    const facets = buildFacets([{ id: 'room', label: 'Room', options: [opt('Kitchen', 3), opt('Hall', 2, true)] }], labels)
    const section = facets[0]?.sections?.[0]
    expect(section?.options.map((o) => o.label)).toEqual(['Kitchen \u00b7 3', 'Hall \u00b7 2'])
    expect(section?.selected).toEqual(['Hall'])
    section?.onToggle('Kitchen')
    expect(toggled).toEqual(['room:Kitchen'])
  })

  it('searches only a long list', () => {
    const long = Array.from({ length: SEARCHABLE_OPTION_LIMIT + 1 }, (_, i) => opt(`v${String(i)}`))
    const facets = buildFacets([{ id: 'l', label: 'L', options: long }, { id: 's', label: 'S', options: [opt('x')] }], labels)
    expect(facets[0]?.sections?.[0]?.searchPlaceholder).toBe('Search')
    expect(facets[1]?.sections?.[0]?.searchPlaceholder).toBeUndefined()
  })

  it('names a boolean filter\'s answers by its label and its negation', () => {
    const filter: KitTableFilter = { id: 'low', label: 'Low battery', options: [opt('true', 1), opt('false', 4)] }
    expect(isBooleanFilter(filter)).toBe(true)
    const section = buildFacets([filter], labels)[0]?.sections?.[0]
    expect(section?.options.map((o) => o.label)).toEqual(['Low battery \u00b7 1', 'Not Low battery \u00b7 4'])
  })

  it('applies the caller\'s option label and skips a filter with no options', () => {
    const facets = buildFacets(
      [{ id: 's', label: 'S', options: [opt('ok')] }, { id: 'empty', label: 'E', options: [] }],
      { ...labels, optionLabel: (_f, v) => (v === 'ok' ? 'All good' : undefined) },
    )
    expect(facets).toHaveLength(1)
    expect(facets[0]?.sections?.[0]?.options[0]?.label).toBe('All good \u00b7 1')
  })
})

describe('sort', () => {
  const columns = [{ id: 'name', label: 'Name' }, { id: 'battery', label: 'Battery' }]

  it('labels the current column with its direction', () => {
    expect(sortButtonLabel({ columnKey: 'battery', dir: 'desc' }, columns, 'Sort')).toBe('Battery ↓')
    expect(sortButtonLabel({ columnKey: 'name', dir: 'asc' }, columns, 'Sort')).toBe('Name ↑')
  })

  it('falls back to the unsorted text for no sort or an unknown column', () => {
    expect(sortButtonLabel(null, columns, 'Sort')).toBe('Sort')
    expect(sortButtonLabel({ columnKey: 'gone', dir: 'asc' }, columns, 'Sort')).toBe('Sort')
  })

  it('a tap on the same column flips the direction, on another starts ascending', () => {
    expect(nextSortForColumn({ columnKey: 'name', dir: 'asc' }, 'name')).toEqual({ columnKey: 'name', dir: 'desc' })
    expect(nextSortForColumn({ columnKey: 'name', dir: 'desc' }, 'name')).toEqual({ columnKey: 'name', dir: 'asc' })
    expect(nextSortForColumn({ columnKey: 'name', dir: 'desc' }, 'battery')).toEqual({ columnKey: 'battery', dir: 'asc' })
    expect(nextSortForColumn(null, 'name')).toEqual({ columnKey: 'name', dir: 'asc' })
  })
})

describe('hasActiveFilter', () => {
  it('counts a search text as something to clear', () => {
    expect(hasActiveFilter({ filtersActive: false, search: '  ' })).toBe(false)
    expect(hasActiveFilter({ filtersActive: false, search: 'x' })).toBe(true)
    expect(hasActiveFilter({ filtersActive: true, search: '' })).toBe(true)
  })
})
