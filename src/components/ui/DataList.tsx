/**
 * DataList — the viewer's compact list for a headless table model ("compact rows + chips", operator
 * 2026-12). Presentational: a plugin runs `useDataTable` from `@dominevo/ui-library/headless` and
 * hands the controller over; search, filter and sort live there, so the web table and this list
 * cannot disagree.
 *
 * Sticky header: search field, sort button (opens a sheet of sortable columns; tapping the current
 * column flips the direction), then a horizontally scrolling row of multi-select filter chips with
 * their counts and a Clear chip. A filter with many options is one chip that opens a sheet.
 */
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ArrowDown, ArrowUp, ArrowUpDown, Check, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { appIconFor } from '../../apps/app-icons.js'
import { kitIconFor } from '../../plugins/kit-shell.js'
import { SkeletonBox } from './SkeletonBox.js'
import { EmptyState } from './EmptyState.js'
import { FilterChip } from './FilterChip.js'
import { MenuRow } from './MenuRow.js'
import { PickerSearchRow, PickerSheet, PickerSheetButton } from './PickerSheet.js'
import {
  buildChips,
  hasActiveFilter,
  nextSortForColumn,
  sortButtonLabel,
  type KitTableController,
  type KitTableSortColumn,
} from './data-list-model.js'
import {
  WIDE_TABLE_MIN_WIDTH,
  applySnapshotOrder,
  columnText,
  detailLine,
  foldColumns,
  groupRows,
  headerSortFor,
  orderByNameThenKey,
  resolveListMode,
  type KitColumn,
  type KitGroupBy,
  type ListItem,
  type OrderSnapshot,
} from './data-list-table-model.js'

export interface DataListProps<Row> {
  /** What `useDataTable(definition, rows)` returned. */
  readonly table: KitTableController<Row>
  /** The sortable columns of the definition, in the order the sort sheet lists them. */
  readonly sortColumns: readonly KitTableSortColumn[]
  /**
   * `fold.detail` (host API 4) is the muted second line the `detail` columns make on a phone: hand it
   * to the row as its `subtitle`. Empty when no `columns` are declared.
   */
  readonly renderRow: (row: Row, fold: { readonly detail: string }) => React.ReactElement
  readonly keyExtractor: (row: Row) => string
  /** Defaults to "Search". */
  readonly searchPlaceholder?: string
  /** Text of an enum option (`optionLabel('room', 'kitchen')`); absent = the raw value. */
  readonly optionLabel?: (filterId: string, value: string) => string | undefined
  /** Shown above the rows' empty state when the plugin has no rows at all (not a filtered-out list). */
  readonly emptyText?: string
  readonly testID?: string
  /** Host API 4 — `auto` (default): rows under 720 px, real columns from 720 px. */
  readonly mode?: 'auto' | 'rows' | 'columns'
  /** The column roles and cells; draws the pinned column header and the columns mode. */
  readonly columns?: readonly KitColumn<Row>[]
  /** `loading` draws skeleton rows of the final shape, `error` the retry state; default `ready`. */
  readonly state?: 'loading' | 'error' | 'ready'
  readonly error?: { readonly message: string; readonly onRetry?: () => void }
  /** The state of a source with no rows at all (not a filtered-out list). */
  readonly empty?: { readonly icon: string; readonly title: string; readonly body?: string; readonly action?: { readonly label: string; readonly onPress: () => void } }
  readonly onEndReached?: () => void
  readonly loadingMore?: boolean
  readonly groupBy?: KitGroupBy<Row>
  /** The row's name: with no sort picked, rows are ordered by it, ties broken by the key (name → id). */
  readonly defaultOrder?: (row: Row) => string
  /** Columns mode: a row tap. (Rows mode: the row from `renderRow` owns its press.) */
  readonly onRowPress?: (row: Row) => void
}

const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__

/** Rows stay readable on a tablet: the list is centred and capped. */
const CONTENT_MAX_WIDTH = 720

export function DataList<Row>({
  table,
  sortColumns,
  renderRow,
  keyExtractor,
  searchPlaceholder,
  optionLabel,
  emptyText,
  testID,
  mode,
  columns,
  state = 'ready',
  error,
  empty,
  onEndReached,
  loadingMore = false,
  groupBy,
  defaultOrder,
  onRowPress,
}: DataListProps<Row>): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const { height, width } = useWindowDimensions()
  const listMode = resolveListMode(mode, width)
  const wide = listMode === 'columns' && width >= WIDE_TABLE_MIN_WIDTH
  const fold = useMemo(() => foldColumns(columns ?? []), [columns])
  if (isDev() && columns !== undefined && fold.problems.length > 0) throw new Error(`DataList: ${fold.problems.join('; ')}`)

  // The order the user sees: name → key when nothing is sorted, then held still (5.4) until the user reorders.
  const snapshot = useRef<OrderSnapshot | null>(null)
  const signature = JSON.stringify([table.sort, table.search, table.filters.map((f) => [f.id, f.options.filter((o) => o.selected).map((o) => o.value)])])
  const ordered = useMemo(() => {
    // Legacy callers (no `columns`, no `defaultOrder`) render `table.rows` exactly as before.
    if (columns === undefined && defaultOrder === undefined) return table.rows
    const base = table.sort === null && defaultOrder !== undefined ? orderByNameThenKey(table.rows, defaultOrder, keyExtractor) : table.rows
    const held = applySnapshotOrder(snapshot.current, base, keyExtractor, signature)
    snapshot.current = held.snapshot
    return held.rows
  }, [table.rows, table.sort, columns, defaultOrder, keyExtractor, signature])
  const items = useMemo(() => groupRows(ordered, groupBy), [ordered, groupBy])
  const [sortOpen, setSortOpen] = useState(false)
  const [menuFilterId, setMenuFilterId] = useState<string | null>(null)

  const chips = useMemo(
    () =>
      buildChips(table.filters, {
        negated: (label) => t('v2.dataList.negated', { label }),
        ...(optionLabel !== undefined ? { optionLabel } : {}),
      }),
    [table.filters, optionLabel, t],
  )
  const active = hasActiveFilter(table)
  const sortText = sortButtonLabel(table.sort, sortColumns, t('v2.dataList.sortButton'))
  const menuFilter = table.filters.find((f) => f.id === menuFilterId) ?? null

  const clear = useCallback(() => {
    table.clearFilters()
  }, [table])

  const headerColumns = useMemo((): readonly KitColumn<Row>[] => {
    if (columns === undefined) return []
    return listMode === 'columns' ? columns.filter((c) => c.mobile !== 'sheet') : [...(fold.primary === undefined ? [] : [fold.primary]), ...fold.keep]
  }, [columns, listMode, fold])
  const sortableIds = useMemo(() => new Set(sortColumns.map((c) => c.id)), [sortColumns])

  const header = (
    <View style={[styles.header, { backgroundColor: colors.background }]}>
      <View style={styles.searchLine}>
        <View style={styles.searchField}>
          <PickerSearchRow
            search={{ value: table.search, onChange: table.setSearch, placeholder: searchPlaceholder ?? t('v2.dataList.searchPlaceholder') }}
            testID={testID === undefined ? undefined : `${testID}-search`}
          />
        </View>
        {sortColumns.length > 0 ? (
          <Pressable
            onPress={() => {
              setSortOpen(true)
            }}
            accessibilityRole="button"
            accessibilityLabel={`${t('v2.dataList.sortTitle')}: ${sortText}`}
            style={[styles.sortButton, { backgroundColor: colors.surface }]}
            testID={testID === undefined ? undefined : `${testID}-sort`}
          >
            <ArrowUpDown size={14} color={colors.foregroundMuted} />
            <Text numberOfLines={1} style={[styles.sortText, { color: colors.foregroundMuted }]}>
              {sortText}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {chips.length > 0 || active ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          {active ? <FilterChip label={t('v2.dataList.clear')} active={false} onPress={clear} accessibilityLabel={t('v2.dataList.clearAll')} /> : null}
          {chips.map((chip) =>
            chip.kind === 'option' ? (
              <FilterChip
                key={chip.key}
                label={chip.label}
                value={String(chip.count)}
                active={chip.selected}
                disabled={chip.count === 0 && !chip.selected}
                onPress={() => {
                  table.toggleFilter(chip.filterId, chip.value)
                }}
                role="button"
              />
            ) : (
              <FilterChip
                key={chip.key}
                label={chip.label}
                count={chip.selectedCount}
                active={chip.selectedCount > 0}
                menu
                onPress={() => {
                  setMenuFilterId(chip.filterId)
                }}
              />
            ),
          )}
        </ScrollView>
      ) : null}
      {headerColumns.length > 0 ? (
        <View style={[styles.columnHeader, { borderBottomColor: colors.border }]} testID={testID === undefined ? undefined : `${testID}-columns`}>
          {headerColumns.map((column) => {
            const sortable = sortableIds.has(column.id)
            const current = table.sort?.columnKey === column.id ? table.sort : null
            const HeaderGlyph = column.headerIcon === undefined ? null : kitIconFor(column.headerIcon)
            const label = column.label
            return (
              <Pressable
                key={column.id}
                disabled={!sortable}
                accessibilityRole={sortable ? 'button' : 'text'}
                accessibilityLabel={sortable ? t('v2.dataList.sortBy', { label }) : label}
                onPress={() => {
                  table.setSort(headerSortFor(table.sort, column.id))
                }}
                style={[styles.columnHeaderCell, cellSize(column, listMode === 'columns'), column.align === 'end' ? styles.alignEnd : null]}
              >
                {HeaderGlyph !== null && listMode !== 'columns' ? <HeaderGlyph size={14} color={colors.foregroundSubtle} /> : (
                  <Text numberOfLines={1} style={[styles.columnHeaderText, { color: colors.foregroundSubtle }]}>
                    {label}
                  </Text>
                )}
                {current === null ? null : current.dir === 'asc' ? <ArrowUp size={12} color={colors.primary} /> : <ArrowDown size={12} color={colors.primary} />}
              </Pressable>
            )
          })}
        </View>
      ) : null}
    </View>
  )

  const footerText =
    table.sort === null || !sortColumns.some((c) => c.id === table.sort?.columnKey)
      ? t('v2.dataList.footerUnsorted', { shown: table.filteredCount, total: table.totalCount })
      : t('v2.dataList.footer', {
          shown: table.filteredCount,
          total: table.totalCount,
          sort: sortColumns.find((c) => c.id === table.sort?.columnKey)?.label ?? '',
        })

  const renderItem = ({ item }: { readonly item: ListItem<Row> }): React.ReactElement => {
    if (item.kind === 'header') {
      return (
        <Text style={[styles.groupHeader, { color: colors.foregroundSubtle }]} accessibilityRole="header">
          {item.label}
        </Text>
      )
    }
    if (listMode === 'columns' && columns !== undefined) {
      return <ColumnsRow row={item.row} columns={headerColumns} onPress={onRowPress} testID={testID === undefined ? undefined : `${testID}-row`} />
    }
    const detail = fold.detail.length > 0 ? detailLine(fold.detail, item.row) : ''
    return renderRow(item.row, { detail })
  }

  if (state === 'loading') {
    return (
      <View style={styles.root} testID={testID}>
        {header}
        <View style={[styles.content, wide ? styles.contentWide : null]} testID={testID === undefined ? undefined : `${testID}-loading`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonBox key={i} style={styles.skeletonRow} />
          ))}
        </View>
      </View>
    )
  }
  if (state === 'error') {
    return (
      <View style={styles.root} testID={testID}>
        <EmptyState
          tone="danger"
          title={t('v2.dataList.errorTitle')}
          body={error?.message}
          {...(error?.onRetry === undefined ? {} : { action: { label: t('v2.dataList.retry'), onPress: error.onRetry } })}
        />
      </View>
    )
  }

  return (
    <View style={styles.root} testID={testID}>
      <FlatList
        data={items}
        keyExtractor={(item) => (item.kind === 'header' ? item.key : keyExtractor(item.row))}
        renderItem={renderItem}
        ListHeaderComponent={header}
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ItemSeparatorComponent={Separator}
        contentContainerStyle={[styles.content, wide ? styles.contentWide : null]}
        onEndReached={onEndReached}
        onEndReachedThreshold={0.4}
        ListEmptyComponent={
          table.totalCount === 0 ? (
            empty !== undefined ? (
              <EmptyState
                icon={appIconFor(empty.icon)}
                title={empty.title}
                body={empty.body}
                {...(empty.action === undefined ? {} : { action: empty.action })}
              />
            ) : (
              <EmptyState title={emptyText ?? t('v2.dataList.noRows')} />
            )
          ) : (
            <EmptyState
              title={t('v2.dataList.emptyTitle')}
              body={t('v2.dataList.emptyBody')}
              action={{ label: t('v2.dataList.clearAll'), onPress: clear }}
            />
          )
        }
        ListFooterComponent={
          table.totalCount > 0 ? (
            <View>
              {loadingMore ? <ActivityIndicator accessibilityLabel={t('v2.dataList.loadingMore')} color={colors.foregroundMuted} style={styles.loadingMore} /> : null}
              <Text style={[styles.footer, { color: colors.foregroundSubtle }]} accessibilityRole="summary">
                {footerText}
              </Text>
            </View>
          ) : undefined
        }
      />
      {sortOpen ? (
        <PickerSheet
          title={t('v2.dataList.sortTitle')}
          onClose={() => {
            setSortOpen(false)
          }}
          headerRight={
            <PickerSheetButton
              label={t('v2.common.close')}
              onPress={() => {
                setSortOpen(false)
              }}
            >
              <X size={16} color={colors.foreground} />
            </PickerSheetButton>
          }
        >
          <ScrollView style={{ maxHeight: height * 0.5 }}>
            {sortColumns.map((column) => {
              const current = table.sort?.columnKey === column.id ? table.sort : null
              return (
                <MenuRow
                  key={column.id}
                  label={column.label}
                  selected={current !== null}
                  trailing={
                    current === null ? null : current.dir === 'asc' ? (
                      <ArrowUp size={16} color={colors.primary} />
                    ) : (
                      <ArrowDown size={16} color={colors.primary} />
                    )
                  }
                  onPress={() => {
                    table.setSort(nextSortForColumn(table.sort, column.id))
                  }}
                />
              )
            })}
            <MenuRow
              label={t('v2.dataList.noSort')}
              selected={table.sort === null}
              trailing={table.sort === null ? <Check size={16} color={colors.primary} /> : null}
              onPress={() => {
                table.setSort(null)
              }}
            />
          </ScrollView>
        </PickerSheet>
      ) : null}
      {menuFilter !== null ? (
        <PickerSheet
          title={menuFilter.label}
          onClose={() => {
            setMenuFilterId(null)
          }}
          headerRight={
            <PickerSheetButton
              label={t('v2.common.done')}
              primary
              onPress={() => {
                setMenuFilterId(null)
              }}
            >
              <Check size={16} color={colors.primaryForeground} />
            </PickerSheetButton>
          }
        >
          <ScrollView style={{ maxHeight: height * 0.5 }}>
            {menuFilter.options.map((option) => (
              <MenuRow
                key={option.value}
                label={optionLabel?.(menuFilter.id, option.value) ?? option.value}
                selected={option.selected}
                trailing={
                  <View style={styles.optionTrailing}>
                    <Text style={[styles.optionCount, { color: colors.foregroundMuted }]}>{String(option.count)}</Text>
                    {option.selected ? <Check size={16} color={colors.primary} /> : null}
                  </View>
                }
                onPress={() => {
                  table.toggleFilter(menuFilter.id, option.value)
                }}
              />
            ))}
          </ScrollView>
        </PickerSheet>
      ) : null}
    </View>
  )
}

/** The width a column takes: a number, or a share of the free width (the primary one gets double in columns mode). */
function cellSize<Row>(column: KitColumn<Row>, columnsMode: boolean): { width: number } | { flex: number } | { flexShrink: 0 } {
  if (typeof column.width === 'number') return { width: column.width }
  if (!columnsMode) return column.mobile === 'primary' ? { flex: 1 } : { flexShrink: 0 }
  return { flex: column.mobile === 'primary' ? 2 : 1 }
}

/** One row of the columns table (from 720 px): a line of cells, the row tap opens the record. */
function ColumnsRow<Row>({ row, columns, onPress, testID }: {
  readonly row: Row
  readonly columns: readonly KitColumn<Row>[]
  readonly onPress: ((row: Row) => void) | undefined
  readonly testID?: string
}): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <Pressable
      testID={testID}
      disabled={onPress === undefined}
      onPress={() => {
        onPress?.(row)
      }}
      style={({ pressed }) => [styles.columnsRow, { backgroundColor: pressed ? colors.surfaceHover : colors.surface }]}
    >
      {columns.map((column) => (
        <View key={column.id} style={[styles.columnsCell, cellSize(column, true), column.align === 'end' ? styles.alignEnd : null]}>
          {column.cell !== undefined ? (
            column.cell(row)
          ) : (
            <Text numberOfLines={1} style={[styles.columnsText, { color: column.mobile === 'primary' ? colors.foreground : colors.foregroundMuted }]}>
              {columnText(column, row)}
            </Text>
          )}
        </View>
      ))}
    </Pressable>
  )
}

function Separator(): React.JSX.Element {
  return <View style={styles.separator} />
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', paddingHorizontal: SPACING.md, paddingBottom: SPACING['3xl'], flexGrow: 1 },
  contentWide: { maxWidth: '100%' },
  header: { gap: SPACING.md, paddingVertical: SPACING.md },
  columnHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.lg, paddingBottom: SPACING.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  columnHeaderCell: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, minHeight: 32 },
  columnHeaderText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  alignEnd: { justifyContent: 'flex-end' },
  columnsRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, minHeight: 52, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm, borderRadius: RADIUS.lg },
  columnsCell: { minWidth: 0, justifyContent: 'center' },
  columnsText: { fontSize: TYPOGRAPHY.size.md },
  groupHeader: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg },
  skeletonRow: { height: 60, borderRadius: RADIUS.lg, marginBottom: SPACING.sm },
  loadingMore: { paddingVertical: SPACING.lg },
  searchLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  searchField: { flex: 1 },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
    maxWidth: '45%',
  },
  sortText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium, flexShrink: 1 },
  chips: { gap: SPACING.md, paddingHorizontal: SPACING.xs },
  separator: { height: SPACING.sm },
  footer: { textAlign: 'center', fontSize: TYPOGRAPHY.size.sm, paddingVertical: SPACING.xl },
  optionTrailing: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  optionCount: { fontSize: TYPOGRAPHY.size.sm },
})
