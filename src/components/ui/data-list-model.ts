/**
 * DataList's pure half: the structural shape of a headless table model (the viewer does not depend
 * on `@dominevo/ui-library`; a plugin hands over what `useDataTable` returned) and the labels and
 * chips derived from it. Nothing here renders.
 */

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

/** An enum filter with more options than this opens a sheet instead of drawing one chip per option. */
export const INLINE_OPTION_LIMIT = 6

export type ChipSpec =
  | { readonly kind: 'option'; readonly key: string; readonly filterId: string; readonly value: string; readonly label: string; readonly count: number; readonly selected: boolean }
  | { readonly kind: 'menu'; readonly key: string; readonly filterId: string; readonly label: string; readonly selectedCount: number }

/** True for the headless boolean filter: its options are exactly `'true'` and `'false'`. */
export function isBooleanFilter(filter: KitTableFilter): boolean {
  const values = filter.options.map((o) => o.value).sort()
  return values.length === 2 && values[0] === 'false' && values[1] === 'true'
}

export interface ChipLabels {
  /** `(filterId, value) => text`; absent or undefined = the raw value. */
  readonly optionLabel?: (filterId: string, value: string) => string | undefined
  /** The label of a boolean filter's "false" chip, e.g. "Not {{label}}". */
  readonly negated: (label: string) => string
}

/** One chip per option for a small filter, one menu chip for a large one. Empty filters draw nothing. */
export function buildChips(filters: readonly KitTableFilter[], labels: ChipLabels): readonly ChipSpec[] {
  const chips: ChipSpec[] = []
  for (const filter of filters) {
    if (filter.options.length === 0) continue
    if (isBooleanFilter(filter)) {
      for (const option of filter.options) {
        const label = option.value === 'true' ? filter.label : labels.negated(filter.label)
        chips.push({ kind: 'option', key: `${filter.id}:${option.value}`, filterId: filter.id, value: option.value, label, count: option.count, selected: option.selected })
      }
    } else if (filter.options.length > INLINE_OPTION_LIMIT) {
      chips.push({ kind: 'menu', key: filter.id, filterId: filter.id, label: filter.label, selectedCount: filter.options.filter((o) => o.selected).length })
    } else {
      for (const option of filter.options) {
        const label = labels.optionLabel?.(filter.id, option.value) ?? option.value
        chips.push({ kind: 'option', key: `${filter.id}:${option.value}`, filterId: filter.id, value: option.value, label, count: option.count, selected: option.selected })
      }
    }
  }
  return chips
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
