/**
 * DataList's pure half: the structural shape of a headless table model (the viewer does not depend
 * on `@dominevo/ui-library`; a plugin hands over what `useDataTable` returned) and the labels and
 * facets derived from it. Nothing here renders.
 */
import type { LibraryFilterDef, LibraryFilterSection } from './LibraryFilterBar.js'

export type KitSortDirection = 'asc' | 'desc'

export interface KitTableSort {
  readonly columnKey: string
  readonly dir: KitSortDirection
}

export interface KitTableFilterOption {
  readonly value: string
  /** How many of ALL the rows carry it. */
  readonly count: number
  readonly selected: boolean
}

export interface KitTableFilter {
  readonly id: string
  readonly label: string
  readonly options: readonly KitTableFilterOption[]
}

/** A sortable column, as the plugin's table definition names it. */
export interface KitTableSortColumn {
  readonly id: string
  readonly label: string
}

/** What `useDataTable(definition, rows)` returns, as far as the list reads it. */
export interface KitTableController<Row> {
  readonly rows: readonly Row[]
  readonly totalCount: number
  readonly filteredCount: number
  readonly filters: readonly KitTableFilter[]
  readonly filtersActive: boolean
  readonly search: string
  readonly sort: KitTableSort | null
  readonly setSearch: (text: string) => void
  readonly toggleFilter: (filterId: string, value: string) => void
  readonly clearFilters: () => void
  readonly setSort: (sort: KitTableSort | null) => void
}

/** A facet with more options than this gets a search box in its picker. */
export const SEARCHABLE_OPTION_LIMIT = 6

/** True for the headless boolean filter: its options are exactly `'true'` and `'false'`. */
export function isBooleanFilter(filter: KitTableFilter): boolean {
  const values = filter.options.map((o) => o.value).sort()
  return values.length === 2 && values[0] === 'false' && values[1] === 'true'
}

export interface FacetLabels {
  /** `(filterId, value) => text`; absent or undefined = the raw value. */
  readonly optionLabel?: (filterId: string, value: string) => string | undefined
  /** The label of a boolean filter's "false" answer, e.g. "Not {{label}}". */
  readonly negated: (label: string) => string
  /** The search box placeholder of a long facet. */
  readonly searchPlaceholder: string
  /** A pick on `(filterId, value)`. */
  readonly onToggle: (filterId: string, value: string) => void
}

/**
 * One facet per filter, ALWAYS drawn by the Library filter bar: a chip stating how many answers are
 * picked, opening the anchored multi-select picker whatever the number of options (the Library's
 * pattern, operator 2026-12). Each answer row carries its count; a long list is searchable. A filter
 * with no options draws nothing.
 */
export function buildFacets(filters: readonly KitTableFilter[], labels: FacetLabels): readonly LibraryFilterDef[] {
  return filters
    .filter((filter) => filter.options.length > 0)
    .map((filter) => {
      const boolean = isBooleanFilter(filter)
      const text = (value: string): string => {
        if (boolean) return value === 'true' ? filter.label : labels.negated(filter.label)
        return labels.optionLabel?.(filter.id, value) ?? value
      }
      const section: LibraryFilterSection = {
        title: filter.label,
        options: filter.options.map((o) => ({ key: o.value, label: `${text(o.value)} · ${String(o.count)}` })),
        selected: filter.options.filter((o) => o.selected).map((o) => o.value),
        onToggle: (value) => {
          labels.onToggle(filter.id, value)
        },
        ...(filter.options.length > SEARCHABLE_OPTION_LIMIT ? { searchPlaceholder: labels.searchPlaceholder } : {}),
      }
      return {
        id: filter.id,
        label: filter.label,
        count: section.selected.length,
        sections: [section],
        testID: `data-list-filter-${filter.id}`,
      }
    })
}

/** The sort button's text: the column label and an arrow, or the "unsorted" text. */
export function sortButtonLabel(sort: KitTableSort | null, columns: readonly KitTableSortColumn[], unsorted: string): string {
  if (sort === null) return unsorted
  const column = columns.find((c) => c.id === sort.columnKey)
  if (column === undefined) return unsorted
  return `${column.label} ${sort.dir === 'asc' ? '↑' : '↓'}`
}

/**
 * What a tap on a column in the sort sheet does: the current column flips direction, another column
 * starts ascending. (Never back to unsorted: the sheet has its own "no sort" row.)
 */
export function nextSortForColumn(sort: KitTableSort | null, columnId: string): KitTableSort {
  if (sort !== null && sort.columnKey === columnId) return { columnKey: columnId, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
  return { columnKey: columnId, dir: 'asc' }
}

/** True when there is something to clear: a search text or any selected filter value. */
export function hasActiveFilter(table: Pick<KitTableController<unknown>, 'filtersActive' | 'search'>): boolean {
  return table.filtersActive || table.search.trim() !== ''
}
