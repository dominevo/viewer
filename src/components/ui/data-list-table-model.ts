/**
 * DataList's table half (host API 4, planning#960 §5.3-5.5), pure: the phone role fold, the mode
 * (rows or real columns), the stable order, the snapshot rule, groups and badges. Nothing renders.
 * The roles are the admin `DataTable`'s (D862 / D1091): one vocabulary on both clients.
 */
import type { ReactElement } from 'react'

import type { KitTableSort } from './data-list-model.js'

/** From this window width a table shows real columns and the 720 content cap is lifted. */
export const WIDE_TABLE_MIN_WIDTH = 720

/**
 * `sheet` columns hold an input and are listed in a sheet on the admin's phone table; a Shell list
 * edits in the record's own screen, so here `sheet` folds away exactly like `hidden`.
 */
export type KitColumnRole = 'primary' | 'keep' | 'detail' | 'sheet' | 'hidden'

export interface KitColumn<Row> {
  /** Matches the headless `TableColumn.id`. */
  readonly id: string
  readonly label: string
  /** The phone role. `TableColumn.mobile` carries it once the library has it; until then it is declared here. */
  readonly mobile: KitColumnRole
  readonly width?: number | 'flex'
  readonly align?: 'start' | 'end'
  /** A header that cannot fit a word (a kept column on the phone): a glyph with the label spoken. */
  readonly headerIcon?: string
  /** The column's raw value; its text is `String(value(row))` when `text` is absent. */
  readonly value?: (row: Row) => unknown
  /** `detail`: what this row contributes to the second line; `null` = nothing for this row. */
  readonly text?: (row: Row) => string | null
  /** Columns mode: the cell. Absent = the column's text. */
  readonly cell?: (row: Row) => ReactElement
}

export function resolveListMode(mode: 'auto' | 'rows' | 'columns' | undefined, width: number): 'rows' | 'columns' {
  if (mode === 'rows' || mode === 'columns') return mode
  return width >= WIDE_TABLE_MIN_WIDTH ? 'columns' : 'rows'
}

/** The most `keep` columns beside the primary one on a phone (the `⋯` trigger counts as one of the row's own). */
export const MAX_KEEP_COLUMNS = 2

export interface ColumnFold<Row> {
  readonly primary: KitColumn<Row> | undefined
  readonly keep: readonly KitColumn<Row>[]
  readonly detail: readonly KitColumn<Row>[]
  readonly problems: readonly string[]
}

export function foldColumns<Row>(columns: readonly KitColumn<Row>[]): ColumnFold<Row> {
  const problems: string[] = []
  const primaries = columns.filter((c) => c.mobile === 'primary')
  if (primaries.length !== 1) problems.push(`a table needs exactly one primary column, got ${String(primaries.length)}`)
  const keepAll = columns.filter((c) => c.mobile === 'keep')
  if (keepAll.length > MAX_KEEP_COLUMNS) problems.push(`at most ${String(MAX_KEEP_COLUMNS)} keep columns fit beside the primary one, got ${String(keepAll.length)}`)
  return {
    primary: primaries[0],
    keep: keepAll.slice(0, MAX_KEEP_COLUMNS),
    detail: columns.filter((c) => c.mobile === 'detail'),
    problems,
  }
}

/** A column's text for a row: `text`, else `String(value)`; `''` when neither says anything. */
export function columnText<Row>(column: KitColumn<Row>, row: Row): string {
  if (column.text !== undefined) return column.text(row) ?? ''
  if (column.value === undefined) return ''
  const value = column.value(row)
  return value === null || value === undefined ? '' : String(value)
}

/** The one muted line under the primary value: the detail columns in column order, separated by " · ". */
export function detailLine<Row>(detail: readonly KitColumn<Row>[], row: Row): string {
  return detail
    .map((c) => columnText(c, row))
    .filter((s) => s !== '')
    .join(' · ')
}

/** What a tap on a column header does: asc, then desc, then back to the default order. Another column starts ascending. */
export function headerSortFor(sort: KitTableSort | null, columnId: string): KitTableSort | null {
  if (sort === null || sort.columnKey !== columnId) return { columnKey: columnId, dir: 'asc' }
  return sort.dir === 'asc' ? { columnKey: columnId, dir: 'desc' } : null
}

/** The default order of a record table: name ascending (case-insensitive), ties broken by the row key. */
export function orderByNameThenKey<Row>(rows: readonly Row[], name: (row: Row) => string, key: (row: Row) => string): Row[] {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })
  return [...rows].sort((a, b) => collator.compare(name(a), name(b)) || (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
}

export interface OrderSnapshot {
  /** Changes when the user changes sort, filter or search. */
  readonly signature: string
  readonly keys: readonly string[]
}

/**
 * The §5.4 rule: rows keep the position they had at the last user-driven reorder. A row whose sort
 * key changed because of an action IN the table (a switch while sorted by state) does not jump;
 * a new signature (sort, filter, search) or a different set of rows takes a fresh snapshot.
 */
export function applySnapshotOrder<Row>(
  previous: OrderSnapshot | null,
  rows: readonly Row[],
  key: (row: Row) => string,
  signature: string,
): { readonly rows: readonly Row[]; readonly snapshot: OrderSnapshot } {
  const keys = rows.map(key)
  const sameSet = previous !== null && previous.signature === signature && previous.keys.length === keys.length && keys.every((k) => previous.keys.includes(k))
  if (!sameSet) return { rows, snapshot: { signature, keys } }
  const position = new Map(previous.keys.map((k, i) => [k, i]))
  const held = [...rows].sort((a, b) => (position.get(key(a)) ?? 0) - (position.get(key(b)) ?? 0))
  return { rows: held, snapshot: previous }
}

export interface KitGroupBy<Row> {
  readonly key: (row: Row) => string
  readonly label: (key: string) => string
}

export type ListItem<Row> =
  | { readonly kind: 'header'; readonly key: string; readonly label: string }
  | { readonly kind: 'row'; readonly key: string; readonly row: Row }

/** Rows with a header at each change of group; groups in first-seen order, rows keeping their order inside. */
export function groupRows<Row>(rows: readonly Row[], groupBy: KitGroupBy<Row> | undefined): readonly ListItem<Row>[] {
  if (groupBy === undefined) return rows.map((row, i) => ({ kind: 'row', key: `row:${String(i)}`, row }))
  const order: string[] = []
  const byGroup = new Map<string, Row[]>()
  for (const row of rows) {
    const g = groupBy.key(row)
    const list = byGroup.get(g)
    if (list === undefined) {
      order.push(g)
      byGroup.set(g, [row])
    } else list.push(row)
  }
  return order.flatMap((g) => [
    { kind: 'header' as const, key: `group:${g}`, label: groupBy.label(g) },
    ...(byGroup.get(g) ?? []).map((row, i) => ({ kind: 'row' as const, key: `row:${g}:${String(i)}`, row })),
  ])
}

export const MAX_ROW_BADGES = 3

/** At most three chips on a row's second line, then "+N". */
export function rowBadges<B>(badges: readonly B[]): { readonly shown: readonly B[]; readonly more: number } {
  return { shown: badges.slice(0, MAX_ROW_BADGES), more: Math.max(0, badges.length - MAX_ROW_BADGES) }
}
