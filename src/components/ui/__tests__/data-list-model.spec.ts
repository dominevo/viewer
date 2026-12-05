import { describe, expect, it } from 'vitest'
import {
  INLINE_OPTION_LIMIT,
  buildChips,
  hasActiveFilter,
  isBooleanFilter,
  nextSortForColumn,
  sortButtonLabel,
  type KitTableFilter,
} from '../data-list-model.js'

const labels = { negated: (l: string) => `Not ${l}` }
const opt = (value: string, count = 1, selected = false) => ({ value, count, selected })

describe('buildChips', () => {
  it('draws one chip per option of a small enum, with its count', () => {
    const filters: KitTableFilter[] = [{ id: 'room', label: 'Room', options: [opt('Kitchen', 3), opt('Hall', 2, true)] }]
    const chips = buildChips(filters, labels)
    expect(chips.map((c) => (c.kind === 'option' ? [c.label, c.count, c.selected] : null))).toEqual([['Kitchen', 3, false], ['Hall', 2, true]])
  })

  it('opens one menu chip for a large enum and reports how many are picked', () => {
    const options = Array.from({ length: INLINE_OPTION_LIMIT + 1 }, (_, i) => opt(`v${String(i)}`, 1, i < 2))
    const chips = buildChips([{ id: 'type', label: 'Type', options }], labels)
    expect(chips).toHaveLength(1)
    expect(chips[0]).toMatchObject({ kind: 'menu', label: 'Type', selectedCount: 2 })
  })

  it('names a boolean filter by its label and its negation', () => {
    const filter: KitTableFilter = { id: 'low', label: 'Low battery', options: [opt('true', 1), opt('false', 4)] }
    expect(isBooleanFilter(filter)).toBe(true)
    expect(buildChips([filter], labels).map((c) => c.label)).toEqual(['Low battery', 'Not Low battery'])
  })

  it('applies the caller\'s option label and skips a filter with no options', () => {
    const chips = buildChips(
      [{ id: 's', label: 'S', options: [opt('ok')] }, { id: 'empty', label: 'E', options: [] }],
      { ...labels, optionLabel: (_f, v) => (v === 'ok' ? 'All good' : undefined) },
    )
    expect(chips.map((c) => c.label)).toEqual(['All good'])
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
