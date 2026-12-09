/**
 * @vitest-environment jsdom
 *
 * DataList's filters are the Library's: ONE chip per facet, always the anchored multi-select picker with
 * the counts in its rows. The old bar drew one inline chip per option of a small filter (and negated
 * chips for a boolean one), so a state filter read "State 24 / Not State 3".
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'

import { mountScreen } from '../../../testing/mount.js'
import { DataList } from '../DataList.js'
import type { KitTableController } from '../data-list-model.js'

vi.mock('../../../connection/ConnectionProvider.js', async () =>
  (await import('../../../testing/connection-stub.js')).connectionStubModule(),
)
afterEach(cleanup)

interface R {
  readonly id: string
}

function byText(text: string): HTMLElement | undefined {
  const node = [...document.body.querySelectorAll('*')].find((el) => el.textContent === text && el.children.length === 0)
  return node instanceof HTMLElement ? node : undefined
}
function press(text: string): void {
  const node = byText(text)
  expect(node, `nothing reads "${text}"`).toBeDefined()
  fireEvent.click(node?.closest('[role="button"],[role="menuitem"],[role="checkbox"]') ?? node ?? document.body)
}

function table(toggle: (f: string, v: string) => void): KitTableController<R> {
  return {
    rows: [],
    totalCount: 0,
    filteredCount: 0,
    filters: [
      { id: 'kind', label: 'Kind', options: [{ value: 'Zeta', count: 4, selected: false }, { value: 'Omega', count: 2, selected: true }] },
      { id: 'state', label: 'State', options: [{ value: 'true', count: 5, selected: false }, { value: 'false', count: 1, selected: false }] },
    ],
    filtersActive: true,
    search: '',
    sort: null,
    setSearch: () => undefined,
    toggleFilter: toggle,
    clearFilters: () => undefined,
    setSort: () => undefined,
  }
}

function mount(toggle: (f: string, v: string) => void) {
  return mountScreen(
    React.createElement(DataList<R>, {
      table: table(toggle),
      sortColumns: [],
      keyExtractor: (r) => r.id,
      renderRow: () => React.createElement('span'),
    }),
  )
}

describe('DataList filter bar', () => {
  it('draws one chip per facet and no inline chip per option', () => {
    mount(vi.fn())
    expect(byText('Kind 1')).toBeDefined()
    expect(byText('State')).toBeDefined()
    expect(byText('Zeta')).toBeUndefined()
    expect(byText('Not State')).toBeUndefined()
  })

  it('opens the anchored picker with the counts in its rows; a pick reaches the table', async () => {
    const toggle = vi.fn()
    mount(toggle)
    press('Kind 1')
    await waitFor(() => expect(byText('Zeta · 4')).toBeDefined())
    expect(byText('Omega · 2')).toBeDefined()
    press('Zeta · 4')
    expect(toggle).toHaveBeenCalledWith('kind', 'Zeta')
  })
})
