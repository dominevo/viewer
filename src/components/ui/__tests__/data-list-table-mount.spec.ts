/**
 * @vitest-environment jsdom
 *
 * `DataList` / `DataListRow` host API 4 in the tree: phone fold under 720 px, real columns from
 * 720 px, the pinned column header and its sort cycle, states, the row's one control (its press
 * never opens the row), the badges' "+N" and the stable name → key order.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import { ThemeProvider } from '../../../theme/theme-provider.js'
import '../../../app/i18n.js'
import { setTestViewport } from '../../../testing/viewport-control.js'
import { DataList } from '../DataList.js'
import { DataListRow } from '../DataListRow.js'
import type { KitTableController } from '../data-list-model.js'
import type { KitColumn } from '../data-list-table-model.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

interface R {
  readonly id: string
  readonly name: string
  readonly kind: string
  readonly on: boolean
}
const rows: R[] = [
  { id: '2', name: 'Bravo', kind: 'Detection', on: true },
  { id: '3', name: 'alpha', kind: 'Summary', on: false },
  { id: '1', name: 'Alpha', kind: 'Timelapse', on: true },
]
const columns: KitColumn<R>[] = [
  { id: 'name', label: 'Name', mobile: 'primary', value: (r) => r.name },
  { id: 'on', label: 'On', mobile: 'keep', cell: (r) => React.createElement('span', null, r.on ? 'is-on' : 'is-off') },
  { id: 'kind', label: 'Kind', mobile: 'detail', value: (r) => r.kind },
  { id: 'owner', label: 'Owner', mobile: 'hidden', value: () => 'someone' },
]

function controller(over: Partial<KitTableController<R>> = {}): KitTableController<R> {
  return {
    rows,
    totalCount: rows.length,
    filteredCount: rows.length,
    filters: [],
    filtersActive: false,
    search: '',
    sort: null,
    setSearch: () => undefined,
    toggleFilter: () => undefined,
    clearFilters: () => undefined,
    setSort: () => undefined,
    ...over,
  }
}

function list(props: Partial<React.ComponentProps<typeof DataList<R>>> = {}) {
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(DataList<R>, {
        table: controller(),
        sortColumns: [{ id: 'name', label: 'Name' }],
        keyExtractor: (r) => r.id,
        renderRow: (r, fold) => React.createElement(DataListRow, { title: r.name, subtitle: fold.detail, testID: `row-${r.id}` }),
        testID: 'list',
        ...props,
      }),
    ),
  )
}

beforeEach(() => setTestViewport({ width: 390, height: 844 }))
afterEach(cleanup)

describe('DataList phone fold', () => {
  it('orders by name then key when nothing is sorted, and folds detail columns into the row subtitle', () => {
    list({ columns, defaultOrder: (r) => r.name })
    const order = screen.getAllByTestId(/^row-/).map((el) => el.getAttribute('data-testid'))
    expect(order).toEqual(['row-1', 'row-3', 'row-2'])
    expect(screen.getByText('Timelapse')).toBeTruthy()
    expect(screen.queryByText('someone')).toBeNull()
  })

  it('draws the pinned column header for the primary and kept columns only, and a header tap cycles the sort', () => {
    const setSort = vi.fn()
    list({ columns, table: controller({ setSort }), sortColumns: [{ id: 'name', label: 'Name' }] })
    const header = screen.getByTestId('list-columns')
    expect(header.textContent).toContain('Name')
    expect(header.textContent).toContain('On')
    expect(header.textContent).not.toContain('Kind')
    fireEvent.click(screen.getByLabelText('Sort by Name'))
    expect(setSort).toHaveBeenCalledWith({ columnKey: 'name', dir: 'asc' })
  })

  it('throws in development for a table with two primary columns', () => {
    const bad: KitColumn<R>[] = [{ id: 'a', label: 'A', mobile: 'primary' }, { id: 'b', label: 'B', mobile: 'primary' }]
    expect(() => list({ columns: bad })).toThrow(/primary/)
  })
})

describe('DataList wide columns', () => {
  it('draws real columns from 720 px, hidden-on-phone ones included, and a row tap opens the record', () => {
    setTestViewport({ width: 1024, height: 768 })
    const onRowPress = vi.fn()
    list({ columns, onRowPress, defaultOrder: (r) => r.name })
    const header = screen.getByTestId('list-columns')
    expect(header.textContent).toContain('Kind')
    expect(header.textContent).toContain('Owner')
    fireEvent.click(screen.getAllByTestId('list-row')[0] as HTMLElement)
    expect(onRowPress).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }))
    expect(screen.getAllByText('someone')).toHaveLength(3)
  })

  it('mode rows keeps the phone shape on a wide window', () => {
    setTestViewport({ width: 1024, height: 768 })
    list({ columns, mode: 'rows' })
    expect(screen.getByTestId('list-columns').textContent).not.toContain('Kind')
  })
})

describe('DataList states', () => {
  it('draws skeleton rows while loading and no rows', () => {
    list({ state: 'loading' })
    expect(screen.getByTestId('list-loading')).toBeTruthy()
    expect(screen.queryByTestId('row-1')).toBeNull()
  })
  it('draws the error with its retry', () => {
    const onRetry = vi.fn()
    list({ state: 'error', error: { message: 'hub said no', onRetry } })
    expect(screen.getByText('hub said no')).toBeTruthy()
    fireEvent.click(screen.getByText('Try again'))
    expect(onRetry).toHaveBeenCalled()
  })
  it('draws the empty state of a source with no rows', () => {
    list({ table: controller({ rows: [], totalCount: 0, filteredCount: 0 }), empty: { icon: 'film', title: 'No rules yet' } })
    expect(screen.getByText('No rules yet')).toBeTruthy()
  })
  it('groups rows under headers', () => {
    list({ groupBy: { key: (r) => r.kind.length > 8 ? 'long' : 'short', label: (k) => `Group ${k}` } })
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(expect.arrayContaining(['Group short', 'Group long']))
  })
})

describe('DataListRow additions', () => {
  const row = (props: Partial<React.ComponentProps<typeof DataListRow>> = {}) =>
    render(React.createElement(ThemeProvider, null, React.createElement(DataListRow, { title: 'Rule', testID: 'r', ...props })))

  it('the switch toggles without opening the row', () => {
    const onPress = vi.fn()
    const onChange = vi.fn()
    row({ onPress, control: { kind: 'switch', value: true, label: 'Rule on', onChange } })
    fireEvent.click(screen.getByLabelText('Rule on'))
    expect(onChange).toHaveBeenCalledWith(false)
    expect(onPress).not.toHaveBeenCalled()
  })

  it('shows three badges and "+N" for the rest', () => {
    row({ badges: ['a', 'b', 'c', 'd', 'e'].map((label) => ({ label })) })
    expect(screen.getByText('c')).toBeTruthy()
    expect(screen.queryByText('d')).toBeNull()
    expect(screen.getByText('+2')).toBeTruthy()
  })

  it('has a menu trigger only when it has items', () => {
    row({ menu: [{ id: 'delete', label: 'Delete', destructive: true, onPress: () => undefined }] })
    expect(screen.getByTestId('r-menu')).toBeTruthy()
    cleanup()
    row({})
    expect(screen.queryByTestId('r-menu')).toBeNull()
  })
})

describe('DataList legacy callers', () => {
  it('a bare list (no columns, no defaultOrder) renders table.rows as given and follows a source reorder', () => {
    const view = list()
    const order = (): (string | null)[] => screen.getAllByTestId(/^row-/).map((el) => el.getAttribute('data-testid'))
    expect(order()).toEqual(['row-2', 'row-3', 'row-1'])
    const reordered = [rows[2]!, rows[0]!, rows[1]!]
    view.rerender(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(DataList<R>, {
          table: controller({ rows: reordered }),
          sortColumns: [{ id: 'name', label: 'Name' }],
          keyExtractor: (r) => r.id,
          renderRow: (r, fold) => React.createElement(DataListRow, { title: r.name, subtitle: fold.detail, testID: `row-${r.id}` }),
          testID: 'list',
        }),
      ),
    )
    expect(order()).toEqual(['row-1', 'row-2', 'row-3'])
  })
})

describe('DataList bottom inset (planning#1241)', () => {
  const padOf = (): number => {
    const row = screen.getAllByTestId(/^row-/)[0]
    let el: HTMLElement | null = row ?? null
    while (el !== null) {
      const pb = parseFloat(getComputedStyle(el).paddingBottom)
      if (pb >= 30) return pb
      el = el.parentElement
    }
    return 0
  }
  it('adds the floating bar inset to the list bottom padding, and nothing outside a provider', async () => {
    const { BottomNavInsetProvider } = await import('../../../navigation/bottom-nav-inset.js')
    list({ columns })
    const bare = padOf()
    cleanup()
    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          BottomNavInsetProvider,
          { inset: 100, children: React.createElement(DataList<R>, {
            table: controller(),
            sortColumns: [{ id: 'name', label: 'Name' }],
            keyExtractor: (r: R) => r.id,
            renderRow: (r: R) => React.createElement(DataListRow, { title: r.name, testID: `row-${r.id}` }),
            columns,
          }) },
        ),
      ),
    )
    expect(padOf()).toBe(bare + 100)
  })
})
