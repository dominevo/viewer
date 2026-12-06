import { describe, expect, it } from 'vitest'

import {
  WIDE_TABLE_MIN_WIDTH,
  applySnapshotOrder,
  detailLine,
  foldColumns,
  groupRows,
  headerSortFor,
  orderByNameThenKey,
  resolveListMode,
  rowBadges,
  type KitColumn,
} from '../data-list-table-model.js'

interface R {
  readonly id: string
  readonly name: string
  readonly kind: string
  readonly scope: string
  readonly on: boolean
}
const col = (id: string, mobile: KitColumn<R>['mobile'], over: Partial<KitColumn<R>> = {}): KitColumn<R> => ({ id, label: id, mobile, ...over })

describe('resolveListMode', () => {
  it('auto is rows under 720 and columns from 720; explicit modes win', () => {
    expect(WIDE_TABLE_MIN_WIDTH).toBe(720)
    expect(resolveListMode(undefined, 719)).toBe('rows')
    expect(resolveListMode('auto', 720)).toBe('columns')
    expect(resolveListMode('rows', 1200)).toBe('rows')
    expect(resolveListMode('columns', 390)).toBe('columns')
  })
})

describe('foldColumns', () => {
  const columns = [col('name', 'primary'), col('on', 'keep'), col('menu', 'keep'), col('extra', 'keep'), col('kind', 'detail'), col('owner', 'hidden'), col('edit', 'sheet')]
  it('keeps the primary, at most two keep columns, folds detail and drops hidden and sheet on the phone', () => {
    const fold = foldColumns(columns)
    expect(fold.primary?.id).toBe('name')
    expect(fold.keep.map((c) => c.id)).toEqual(['on', 'menu'])
    expect(fold.detail.map((c) => c.id)).toEqual(['kind'])
    expect(fold.problems.join(' ')).toMatch(/keep/)
  })
  it('reports a table with no primary or with two', () => {
    expect(foldColumns([col('a', 'keep')]).problems.join(' ')).toMatch(/primary/)
    expect(foldColumns([col('a', 'primary'), col('b', 'primary')]).problems.join(' ')).toMatch(/primary/)
  })
})

describe('detailLine', () => {
  const row: R = { id: '1', name: 'Front door', kind: 'Detection', scope: '', on: true }
  it('joins the detail texts in column order with a middle dot and skips empty ones', () => {
    const columns = [col('kind', 'detail', { value: (r) => r.kind }), col('scope', 'detail', { text: (r) => r.scope }), col('on', 'detail', { text: () => '2 cameras' })]
    expect(detailLine(columns, row)).toBe('Detection · 2 cameras')
  })
  it('a null text hides the column for that row', () => {
    expect(detailLine([col('kind', 'detail', { text: () => null })], row)).toBe('')
  })
})

describe('headerSortFor', () => {
  it('cycles asc then desc then the default order', () => {
    expect(headerSortFor(null, 'name')).toEqual({ columnKey: 'name', dir: 'asc' })
    expect(headerSortFor({ columnKey: 'name', dir: 'asc' }, 'name')).toEqual({ columnKey: 'name', dir: 'desc' })
    expect(headerSortFor({ columnKey: 'name', dir: 'desc' }, 'name')).toBeNull()
    expect(headerSortFor({ columnKey: 'kind', dir: 'desc' }, 'name')).toEqual({ columnKey: 'name', dir: 'asc' })
  })
})

describe('orderByNameThenKey', () => {
  const rows: R[] = [
    { id: '3', name: 'beta', kind: '', scope: '', on: true },
    { id: '2', name: 'Alpha', kind: '', scope: '', on: false },
    { id: '1', name: 'alpha', kind: '', scope: '', on: true },
  ]
  it('orders by name ignoring case, then by key, whatever the input order', () => {
    const order = (input: readonly R[]) => orderByNameThenKey(input, (r) => r.name, (r) => r.id).map((r) => r.id)
    expect(order(rows)).toEqual(['1', '2', '3'])
    expect(order([...rows].reverse())).toEqual(['1', '2', '3'])
  })
  it('does not depend on the on/off state', () => {
    const flipped = rows.map((r) => ({ ...r, on: !r.on }))
    expect(orderByNameThenKey(flipped, (r) => r.name, (r) => r.id).map((r) => r.id)).toEqual(['1', '2', '3'])
  })
})

describe('applySnapshotOrder', () => {
  const key = (r: R): string => r.id
  const mk = (id: string, on = true): R => ({ id, name: id, kind: '', scope: '', on })
  it('keeps positions while only row contents change under the same sort, filter and search', () => {
    const first = applySnapshotOrder(null, [mk('a'), mk('b'), mk('c')], key, 'sig')
    // a switch flipped and the sorted-by-state order would now put `a` last: it must stay put
    const second = applySnapshotOrder(first.snapshot, [mk('b'), mk('c'), mk('a', false)], key, 'sig')
    expect(second.rows.map(key)).toEqual(['a', 'b', 'c'])
    expect(second.rows.find((r) => r.id === 'a')?.on).toBe(false)
  })
  it('re-snapshots when the user changes sort, filter or search', () => {
    const first = applySnapshotOrder(null, [mk('a'), mk('b')], key, 'sig-1')
    const second = applySnapshotOrder(first.snapshot, [mk('b'), mk('a')], key, 'sig-2')
    expect(second.rows.map(key)).toEqual(['b', 'a'])
  })
  it('re-snapshots when the set of rows changes (a row was created or deleted)', () => {
    const first = applySnapshotOrder(null, [mk('a'), mk('b')], key, 'sig')
    const second = applySnapshotOrder(first.snapshot, [mk('b'), mk('c'), mk('a')], key, 'sig')
    expect(second.rows.map(key)).toEqual(['b', 'c', 'a'])
  })
})

describe('groupRows', () => {
  it('inserts a header at each change of group, in first-seen order', () => {
    const rows = [{ g: 'x', id: '1' }, { g: 'x', id: '2' }, { g: 'y', id: '3' }]
    const items = groupRows(rows, { key: (r) => r.g, label: (k) => `G ${k}` })
    expect(items.map((i) => (i.kind === 'header' ? `# ${i.label}` : i.row.id))).toEqual(['# G x', '1', '2', '# G y', '3'])
  })
  it('is the plain list without groupBy', () => {
    expect(groupRows([{ id: '1' }], undefined)).toEqual([{ kind: 'row', row: { id: '1' }, key: 'row:0' }])
  })
})

describe('rowBadges', () => {
  it('shows at most three badges then +N', () => {
    const b = (label: string) => ({ label })
    expect(rowBadges([b('a'), b('b')])).toEqual({ shown: [b('a'), b('b')], more: 0 })
    const r = rowBadges([b('a'), b('b'), b('c'), b('d'), b('e')])
    expect(r.shown.map((x) => x.label)).toEqual(['a', 'b', 'c'])
    expect(r.more).toBe(2)
  })
})
