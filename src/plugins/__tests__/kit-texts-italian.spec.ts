/**
 * @vitest-environment jsdom
 *
 * The texts the kit draws itself follow the app's language: an Italian app never reads "Cancel",
 * "More actions", "Sort by" or "4 of 4 · sorted by Nome" in a plugin frame. And the Italian reads
 * right for any count and any noun: a text that agrees with one number or one gender is wrong for
 * the rest.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { ThemeProvider } from '../../theme/theme-provider.js'
import i18n from '../../app/i18n.js'
import { setTestViewport } from '../../testing/viewport-control.js'
import { ActionSheet } from '../../components/ui/ActionSheet.js'
import { DataList } from '../../components/ui/DataList.js'
import { DataListRow } from '../../components/ui/DataListRow.js'
import type { KitTableController } from '../../components/ui/data-list-model.js'

vi.stubGlobal('__DEV__', true)
vi.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => null }))

interface R {
  readonly id: string
  readonly name: string
}

function rowsOf(count: number): R[] {
  return Array.from({ length: count }, (_, i) => ({ id: String(i + 1), name: `Riga ${i + 1}` }))
}

function controller(rows: readonly R[], over: Partial<KitTableController<R>> = {}): KitTableController<R> {
  return {
    rows: [...rows],
    totalCount: rows.length,
    filteredCount: rows.length,
    filters: [],
    filtersActive: false,
    search: '',
    sort: { columnKey: 'name', dir: 'asc' },
    setSearch: () => undefined,
    toggleFilter: () => undefined,
    clearFilters: () => undefined,
    setSort: () => undefined,
    ...over,
  }
}

function themed(node: React.ReactElement): void {
  render(React.createElement(ThemeProvider, null, node))
}

function list(count: number, over: Partial<KitTableController<R>> = {}): void {
  themed(
    React.createElement(DataList<R>, {
      table: controller(rowsOf(count), over),
      sortColumns: [{ id: 'name', label: 'Nome' }],
      keyExtractor: (r) => r.id,
      renderRow: (r) =>
        React.createElement(DataListRow, {
          title: r.name,
          testID: `row-${r.id}`,
          menu: [{ id: 'open', label: 'Apri', onPress: () => undefined }],
        }),
      testID: 'list',
    }),
  )
}

const pageText = (): string => document.body.textContent ?? ''

beforeAll(async () => {
  await i18n.changeLanguage('it')
})
afterAll(async () => {
  await i18n.changeLanguage('en')
})
beforeEach(() => setTestViewport({ width: 390, height: 844 }))
afterEach(cleanup)

describe('the kit in Italian', () => {
  it('ActionSheet closes with Annulla', () => {
    themed(
      React.createElement(ActionSheet, {
        visible: true,
        title: 'Quale?',
        actions: [{ id: 'a', label: 'Questo', onPress: () => undefined }],
        onClose: () => undefined,
      }),
    )
    expect(screen.getByText('Annulla')).toBeTruthy()
    expect(screen.queryByText('Cancel')).toBeNull()
  })

  it('DataList footer counts and names the sort without agreeing with a number', () => {
    list(4)
    expect(pageText()).toContain('4 di 4 · ordinamento per Nome')
    expect(pageText()).not.toMatch(/sorted by| of 4|ordinati/)
  })

  it('DataList footer reads right for one row', () => {
    list(1)
    expect(pageText()).toContain('1 di 1 · ordinamento per Nome')
  })

  it('DataList footer without a sort is the count alone', () => {
    list(2, { sort: null })
    expect(pageText()).toContain('2 di 2')
    expect(pageText()).not.toMatch(/ordinamento| of 2/)
  })

  it('the sort control and its menu say Ordina per', async () => {
    list(2)
    const sort = screen.getByTestId('list-sort')
    expect(sort.getAttribute('aria-label')).toMatch(/^Ordina per: /)
    fireEvent.click(sort)
    await waitFor(() => expect(screen.getAllByText('Ordina per').length).toBeGreaterThan(0)) // the button is measured first
    expect(pageText()).not.toContain('Sort by')
  })

  it('the row menu is Altre azioni', () => {
    list(1)
    expect(screen.getAllByLabelText('Altre azioni').length).toBe(1)
    expect(screen.queryByLabelText('More actions')).toBeNull()
  })
})

describe('Italian kit texts that carry a noun do not agree with its gender', () => {
  // The kind is "Istantanea", "Clip", "Ritaglio volto": a participle glued to it is right for one of them only.
  const kind = 'Istantanea'

  it('gallery notices name the file, not the kind, as what was saved or removed', () => {
    expect(i18n.t('v2.kit.gallery.saved', { kind })).toBe('Istantanea: file salvato su questo dispositivo')
    expect(i18n.t('v2.kit.gallery.deleted', { kind })).toBe('Istantanea: file eliminato')
    expect(i18n.t('v2.kit.gallery.missingBody', { kind, date: '3 dic' })).toBe('Istantanea: file rimosso dalla conservazione il 3 dic.')
    expect(i18n.t('v2.kit.gallery.missingBodyNoDate', { kind })).toBe('Istantanea: file rimosso dalla conservazione.')
  })
})
