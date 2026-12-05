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
import React, { useCallback, useMemo, useState } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ArrowDown, ArrowUp, ArrowUpDown, Check, X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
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

export interface DataListProps<Row> {
  /** What `useDataTable(definition, rows)` returned. */
  readonly table: KitTableController<Row>
  /** The sortable columns of the definition, in the order the sort sheet lists them. */
  readonly sortColumns: readonly KitTableSortColumn[]
  readonly renderRow: (row: Row) => React.ReactElement
  readonly keyExtractor: (row: Row) => string
  /** Defaults to "Search". */
  readonly searchPlaceholder?: string
  /** Text of an enum option (`optionLabel('room', 'kitchen')`); absent = the raw value. */
  readonly optionLabel?: (filterId: string, value: string) => string | undefined
  /** Shown above the rows' empty state when the plugin has no rows at all (not a filtered-out list). */
  readonly emptyText?: string
  readonly testID?: string
}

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
}: DataListProps<Row>): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const { height } = useWindowDimensions()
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

  return (
    <View style={styles.root} testID={testID}>
      <FlatList
        data={table.rows}
        keyExtractor={keyExtractor}
        renderItem={({ item }) => renderRow(item)}
        ListHeaderComponent={header}
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ItemSeparatorComponent={Separator}
        contentContainerStyle={styles.content}
        ListEmptyComponent={
          table.totalCount === 0 ? (
            <EmptyState title={emptyText ?? t('v2.dataList.noRows')} />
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
            <Text style={[styles.footer, { color: colors.foregroundSubtle }]} accessibilityRole="summary">
              {footerText}
            </Text>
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

function Separator(): React.JSX.Element {
  return <View style={styles.separator} />
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', paddingHorizontal: SPACING.md, paddingBottom: SPACING['3xl'], flexGrow: 1 },
  header: { gap: SPACING.md, paddingVertical: SPACING.md },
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
