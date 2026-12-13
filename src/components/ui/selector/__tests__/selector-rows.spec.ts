/**
 * The viewer renderer's decisions over the shared selector core, pure.
 *
 * Pinned: a query drops a section with no match (its title must not head
 * nothing) and matches the way the core does (accent-insensitive, every
 * word); loading, failed, empty and "no match" are four bodies; a tick box
 * and a radio both announce `checked`, a menu row neither; only a tick keeps
 * the surface open; a one-option selector is hidden unless something is ticked.
 */
import { describe, expect, it } from 'vitest'
import { SELECTOR_SEARCH_MIN_OPTIONS, type SelectorOption } from '@dominevo/ui-library/headless'

import {
  countSelectorOptions,
  filterSelectorTree,
  flattenSelectorOptions,
  selectorBody,
  selectorClosesOnPick,
  selectorRowAccessibility,
  selectorSearchShown,
  selectorSectionTitleShown,
  selectorTriggerShown,
  visibleSelectorSections,
  type SelectorSection,
} from '../selector-rows.js'

const option = (value: string, label: string): SelectorOption => ({ value, label })

const cameras: SelectorSection = {
  id: 'cameras',
  title: 'Cameras',
  options: [option('1', 'Front door'), option('2', 'Garden'), option('3', 'Entrée café')],
  selected: ['2'],
}
const rules: SelectorSection = {
  id: 'rules',
  title: 'Rules',
  options: [option('r1', 'Night watch')],
  selected: [],
}

function many(count: number): SelectorSection {
  return {
    id: 'many',
    options: Array.from({ length: count }, (_, i) => option(String(i), `Option ${String(i)}`)),
    selected: [],
  }
}

describe('visibleSelectorSections', () => {
  it('returns the same sections for an empty or blank query', () => {
    expect(visibleSelectorSections([cameras, rules], '')).toEqual([cameras, rules])
    expect(visibleSelectorSections([cameras, rules], '   ')).toEqual([cameras, rules])
  })

  it('drops a section with no match and keeps the ticks of the one that stays', () => {
    const visible = visibleSelectorSections([cameras, rules], 'garden')
    expect(visible.map((s) => s.id)).toEqual(['cameras'])
    expect(visible[0]?.options.map((o) => o.value)).toEqual(['2'])
    expect(visible[0]?.selected).toEqual(['2'])
  })

  it('matches the way the core does: accents folded, every word, any order', () => {
    const visible = visibleSelectorSections([cameras], 'cafe entree')
    expect(visible[0]?.options.map((o) => o.value)).toEqual(['3'])
  })
})

describe('selectorSearchShown', () => {
  it('counts the options of every section against the shared threshold', () => {
    expect(countSelectorOptions([cameras, rules])).toBe(4)
    expect(selectorSearchShown([cameras, rules], 'auto')).toBe(false)
    expect(selectorSearchShown([many(SELECTOR_SEARCH_MIN_OPTIONS - 1)], undefined)).toBe(false)
    expect(selectorSearchShown([many(SELECTOR_SEARCH_MIN_OPTIONS)], undefined)).toBe(true)
  })

  it('an explicit answer wins either way', () => {
    expect(selectorSearchShown([cameras], true)).toBe(true)
    expect(selectorSearchShown([many(SELECTOR_SEARCH_MIN_OPTIONS)], false)).toBe(false)
  })
})

describe('selectorBody', () => {
  const none: SelectorSection = { id: 'none', options: [], selected: [] }

  it('an unanswered or failed source is never an empty list', () => {
    expect(selectorBody('loading', [none], [none])).toBe('loading')
    expect(selectorBody('failed', [none], [none])).toBe('failed')
  })

  it('tells a list with no rows from a search with no match', () => {
    expect(selectorBody('ready', [none], [none])).toBe('empty')
    expect(selectorBody('ready', [cameras], visibleSelectorSections([cameras], 'zzz'))).toBe('noMatches')
    expect(selectorBody('ready', [cameras], [cameras])).toBe('rows')
  })
})

describe('selectorSectionTitleShown', () => {
  it('a popover has no title of its own, so a section keeps its', () => {
    expect(selectorSectionTitleShown('popover', 1, 'Cameras', 'Cameras')).toBe(true)
  })

  it('a sheet does not repeat its own title over a lone section', () => {
    expect(selectorSectionTitleShown('sheet', 1, 'Cameras', 'Cameras')).toBe(false)
    expect(selectorSectionTitleShown('sheet', 1, 'Sort by', 'Display')).toBe(true)
    expect(selectorSectionTitleShown('sheet', 2, 'Cameras', 'Cameras')).toBe(true)
  })

  it('an empty title (the lead group of a grouped list) is not drawn either', () => {
    expect(selectorSectionTitleShown('popover', 3, '', 'Location')).toBe(false)
    expect(selectorSectionTitleShown('sheet', 3, '', 'Location')).toBe(false)
  })

  it('a flat list has no title to draw', () => {
    expect(selectorSectionTitleShown('popover', 1, undefined, 'Type')).toBe(false)
  })
})

describe('selectorRowAccessibility', () => {
  it('a tick is a checkbox with `checked`', () => {
    expect(selectorRowAccessibility('multi', true, false)).toEqual({
      role: 'checkbox',
      state: { checked: true, disabled: false },
    })
  })

  it('a choice is a radio with `checked`', () => {
    expect(selectorRowAccessibility('single', false, false)).toEqual({
      role: 'radio',
      state: { checked: false, disabled: false },
    })
  })

  it('a menu row is a menu item and says when it is disabled', () => {
    expect(selectorRowAccessibility('menu', false, true)).toEqual({ role: 'menuitem', state: { disabled: true } })
  })
})

describe('closing and hiding', () => {
  it('a choice and a menu row close the surface, a tick does not', () => {
    expect(selectorClosesOnPick('single')).toBe(true)
    expect(selectorClosesOnPick('menu')).toBe(true)
    expect(selectorClosesOnPick('multi')).toBe(false)
  })

  it('a selector with one answered option is not drawn, unless a tick could not be undone', () => {
    expect(selectorTriggerShown('ready', 1, 0)).toBe(false)
    expect(selectorTriggerShown('ready', 1, 1)).toBe(true)
    expect(selectorTriggerShown('ready', 2, 0)).toBe(true)
  })

  it('a source that has not answered keeps its trigger: not known is not absent', () => {
    expect(selectorTriggerShown('loading', 0, 0)).toBe(true)
    expect(selectorTriggerShown('failed', 0, 0)).toBe(true)
  })
})

describe('nested options', () => {
  const tree: readonly SelectorOption[] = [
    { value: 'z', label: 'Zone', children: [{ value: 'r1', label: 'Hall', children: [option('s', 'Shelf')] }, option('r2', 'Lounge')] },
    option('y', 'Yard'),
  ]

  it('flattens depth-first with each row\'s depth', () => {
    expect(flattenSelectorOptions(tree).map((e) => [e.option.value, e.depth])).toEqual([
      ['z', 0], ['r1', 1], ['s', 2], ['r2', 1], ['y', 0],
    ])
  })

  it('a list without children is every row at depth 0, unchanged', () => {
    const flat = [option('a', 'A'), option('b', 'B')]
    expect(flattenSelectorOptions(flat)).toEqual([{ option: flat[0], depth: 0 }, { option: flat[1], depth: 0 }])
  })

  it('counts the nested rows too', () => {
    expect(countSelectorOptions([{ id: 's', options: tree, selected: [] }])).toBe(5)
  })

  it('a query keeps the path to a match at any depth, and a matching parent keeps its subtree', () => {
    expect(filterSelectorTree(tree, 'shelf')).toEqual([
      { value: 'z', label: 'Zone', children: [{ value: 'r1', label: 'Hall', children: [option('s', 'Shelf')] }] },
    ])
    expect(filterSelectorTree(tree, 'zone')).toEqual([tree[0]])
    expect(filterSelectorTree(tree, '')).toBe(tree)
  })
})
