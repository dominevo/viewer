/**
 * SelectorList — the rows of every selector, in a sheet or a popover alike:
 * titled sections, a tick box per row of a multi choice, a check mark on the
 * current single choice, plain rows for a menu. What a row announces and which
 * rows a query leaves come from the shared core (`selector-rows.ts`).
 *
 * An unanswered source is not an empty one: loading, failed, empty and "no
 * match" are four different bodies.
 */
import React from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SelectorLabels, SelectorOption, SelectorPresentation } from '@dominevo/ui-library/headless'

import { Check, ChevronDown, ChevronRight } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { accentInk, CONTROL, dangerInk, MENU, menuHighlight, RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { Button } from '../Button.js'
import { SectionLabel } from '../SectionLabel.js'
import { SkeletonBox } from '../SkeletonBox.js'
import {
  buildSelectorRows,
  flattenSelectorOptions,
  selectorBody,
  selectorSectionAllTicked,
  selectorSectionSelectedCount,
  withCollapsedSections,
  type SelectorListRow,
  selectorRowAccessibility,
  selectorSectionTitleShown,
  visibleSelectorSections,
  type SelectorListKind,
  type SelectorSection,
  type SelectorSourceState,
} from './selector-rows.js'

export interface SelectorListProps {
  readonly kind: SelectorListKind
  /** The surface's label: a section titled like it is not titled twice in a sheet. */
  readonly label: string
  readonly sections: readonly SelectorSection[]
  readonly query: string
  readonly presentation: SelectorPresentation
  readonly state?: SelectorSourceState
  readonly onRetry?: () => void
  readonly labels: SelectorLabels
  /** A row was pressed: the owner decides what that means (tick, choose, run). */
  readonly onPick: (sectionId: string, value: string) => void
  /** Text of a list with no rows at all; default the shared "nothing to choose". */
  readonly emptyMessage?: string
  /** Rows carry `<testID>-option-<value>`. */
  readonly testID?: string
  /** An icon is data (`option.iconId`): the owner maps the id to a glyph of its own set. */
  readonly renderIcon?: SelectorIconRenderer
  /** Window the rows (one `FlatList`, no outer scroller) instead of mounting every one. */
  readonly virtualised?: boolean
  /** A group's Select all / Clear: the owner ticks or unticks every row of that section. */
  readonly onSelectSection?: (sectionId: string, next: 'all' | 'none') => void
  /** Titled groups fold behind a chevron: the ids that are folded now, and the toggle. */
  readonly collapsed?: ReadonlySet<string>
  readonly onToggleSection?: (sectionId: string, expanded: boolean) => void
}

/** Draws the glyph an option's `iconId` names, in the given colour; `null` draws nothing. */
export type SelectorIconRenderer = (iconId: string, color: string) => React.ReactNode

const SKELETON_ROWS = 3
const NONE_COLLAPSED: ReadonlySet<string> = new Set()
/** How many rows a windowed list mounts first, and per batch. */
const WINDOW_ROWS = 30

export function SelectorList({
  kind,
  label,
  sections,
  query,
  presentation,
  state = 'ready',
  onRetry,
  labels,
  onPick,
  emptyMessage,
  testID,
  renderIcon,
  virtualised = false,
  onSelectSection,
  collapsed,
  onToggleSection,
}: SelectorListProps): React.JSX.Element {
  const { colors } = useTheme()
  const visible = visibleSelectorSections(sections, query)
  const body = selectorBody(state, sections, visible)

  if (body === 'loading') {
    return (
      <View style={styles.status} accessibilityLabel={labels.loading}>
        {Array.from({ length: SKELETON_ROWS }, (_, i) => (
          <SkeletonBox key={i} style={styles.skeleton} />
        ))}
      </View>
    )
  }
  if (body === 'failed') {
    return (
      <View style={styles.status}>
        <Text style={[styles.statusText, { color: colors.foregroundMuted }]}>{labels.failed}</Text>
        {onRetry !== undefined ? <Button label={labels.retry} kind="secondary" onPress={onRetry} /> : null}
      </View>
    )
  }
  if (body === 'empty' || body === 'noMatches') {
    return (
      <View style={styles.status}>
        <Text style={[styles.statusText, { color: colors.foregroundMuted }]}>
          {body === 'noMatches' ? labels.noMatches : (emptyMessage ?? labels.noOptions)}
        </Text>
      </View>
    )
  }

  const showTitle = (section: SelectorSection): boolean =>
    section.title !== undefined && selectorSectionTitleShown(presentation, sections.length, section.title, label)
  const rowTestID = (value: string): { testID?: string } =>
    testID !== undefined ? { testID: `${testID}-option-${value}` } : {}
  const header = (section: SelectorSection): React.JSX.Element => (
    <SelectorGroupHeader
      key={`h:${section.id}`}
      section={section}
      kind={kind}
      labels={labels}
      {...(onSelectSection !== undefined ? { onSelectSection } : {})}
      {...(collapsed !== undefined && onToggleSection !== undefined
        ? { expanded: !collapsed.has(section.id), onToggle: () => onToggleSection(section.id, collapsed.has(section.id)) }
        : {})}
      {...(testID !== undefined ? { testID: `${testID}-group-${section.id}` } : {})}
    />
  )
  const option = (
    sectionId: string,
    entry: { readonly option: SelectorOption; readonly depth: number },
    selected: boolean,
  ): React.JSX.Element => (
    <SelectorRow
      key={`${sectionId}:${entry.option.value}`}
      kind={kind}
      option={entry.option}
      depth={entry.depth}
      selected={selected}
      compact={presentation === 'sheet'}
      {...(renderIcon !== undefined ? { renderIcon } : {})}
      onPress={() => onPick(sectionId, entry.option.value)}
      {...rowTestID(entry.option.value)}
    />
  )

  if (virtualised) {
    const originals = new Map(visible.map((section) => [section.id, section]))
    const rows = buildSelectorRows(withCollapsedSections(visible, collapsed ?? NONE_COLLAPSED), showTitle)
    return (
      <FlatList<SelectorListRow>
        testID={testID !== undefined ? `${testID}-list` : undefined}
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) =>
          item.kind === 'header' ? header(originals.get(item.section.id) ?? item.section) : option(item.sectionId, item, item.selected)
        }
        initialNumToRender={WINDOW_ROWS}
        maxToRenderPerBatch={WINDOW_ROWS}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      />
    )
  }

  return (
    <View>
      {visible.map((section) => (
        <View key={section.id} style={styles.section}>
          {section.hint !== undefined ? (
            <Text style={[styles.hint, { color: colors.foregroundMuted }]}>{section.hint}</Text>
          ) : null}
          {showTitle(section) ? header(section) : null}
          <View style={styles.list}>
            {flattenSelectorOptions(collapsed?.has(section.id) === true ? [] : section.options).map((entry) =>
              option(section.id, entry, section.selected.includes(entry.option.value)),
            )}
          </View>
        </View>
      ))}
    </View>
  )
}

interface SelectorGroupHeaderProps {
  readonly section: SelectorSection
  readonly kind: SelectorListKind
  readonly labels: SelectorLabels
  readonly onSelectSection?: (sectionId: string, next: 'all' | 'none') => void
  /** Present when groups fold: whether this one is open, and the toggle. */
  readonly expanded?: boolean
  readonly onToggle?: () => void
  readonly testID?: string
}

/**
 * A group's title with ITS OWN tick count (`selected/total` where the owner offers bulk actions), a
 * chevron when groups fold, and its Select all / Clear, which never shrinks away on a narrow phone.
 */
function SelectorGroupHeader({ section, kind, labels, onSelectSection, expanded, onToggle, testID }: SelectorGroupHeaderProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const { t } = useTranslation()
  const allTicked = selectorSectionAllTicked(section)
  const own = selectorSectionSelectedCount(section)
  const bulk = kind === 'multi' && onSelectSection !== undefined
  const value = bulk
    ? `${String(own)}/${String(flattenSelectorOptions(section.options).length)}`
    : own > 0
      ? String(own)
      : labels.all
  const Chevron = expanded === true ? ChevronDown : ChevronRight
  const title = (
    <>
      {expanded !== undefined ? <Chevron size={16} color={colors.foregroundSubtle} /> : null}
      <SectionLabel level="group" {...(kind === 'multi' ? { value } : {})} style={styles.sectionLabel}>
        {section.title ?? ''}
      </SectionLabel>
    </>
  )
  return (
    <View testID={testID} style={styles.groupHeader}>
      {onToggle !== undefined ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: expanded === true }}
          accessibilityLabel={section.title}
          onPress={onToggle}
          style={styles.groupTitle}
        >
          {title}
        </Pressable>
      ) : (
        <View style={styles.groupTitle}>{title}</View>
      )}
      {bulk ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={6}
          style={styles.groupActionBox}
          testID={testID !== undefined ? `${testID}-bulk` : undefined}
          onPress={() => onSelectSection(section.id, allTicked ? 'none' : 'all')}
        >
          <Text style={[styles.groupAction, { color: allTicked ? colors.foregroundMuted : accentInk(mode) }]}>
            {allTicked ? labels.clear : t('v2.selector.selectAll')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

interface SelectorRowProps {
  readonly kind: SelectorListKind
  readonly option: SelectorOption
  readonly selected: boolean
  /** How many parents the row sits under: each level is indented one step. */
  readonly depth: number
  /** A sheet's rows are a full touch target tall. */
  readonly compact: boolean
  readonly renderIcon?: SelectorIconRenderer
  readonly onPress: () => void
  readonly testID?: string
}

function SelectorRow({ kind, option, selected, depth, compact, renderIcon, onPress, testID }: SelectorRowProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const disabled = option.disabled === true
  const a11y = selectorRowAccessibility(kind, selected, disabled)
  const marked = selected && kind !== 'menu'
  const ink = disabled ? colors.foregroundDisabled : option.tone === 'danger' ? dangerInk(mode) : colors.foreground
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={a11y.role}
      accessibilityState={a11y.state}
      // The web build reads the state from these; `accessibilityState` is native only.
      {...(a11y.state.checked !== undefined ? { 'aria-checked': a11y.state.checked } : {})}
      aria-disabled={disabled}
      accessibilityLabel={option.label}
      style={({ pressed }) => [
        styles.row,
        compact ? styles.rowCompact : styles.rowMenu,
        depth > 0 ? { paddingLeft: (compact ? SPACING.sm : SPACING.lg) + depth * SPACING.xl } : null,
        { backgroundColor: marked ? colors.primary + '22' : pressed ? menuHighlight(mode) : 'transparent' },
      ]}
    >
      {option.iconId !== undefined && renderIcon !== undefined
        ? renderIcon(option.iconId, selected && kind !== 'menu' ? accentInk(mode) : colors.foregroundMuted)
        : null}
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowLabel, { color: ink }]}>
          {option.label}
        </Text>
        {option.detail !== undefined ? (
          <Text numberOfLines={1} style={[styles.rowDetail, { color: colors.foregroundMuted }]}>
            {option.detail}
          </Text>
        ) : null}
      </View>
      {option.count !== undefined ? (
        <Text style={[styles.rowCount, { color: colors.foregroundMuted }]}>{String(option.count)}</Text>
      ) : null}
      {kind === 'multi' ? (
        <View style={[styles.box, { borderColor: selected ? colors.primary : colors.foregroundSubtle }]}>
          {selected ? <Check size={14} color={accentInk(mode)} /> : null}
        </View>
      ) : null}
      {kind === 'single' ? (
        <View style={styles.mark}>{selected ? <Check size={16} color={accentInk(mode)} /> : null}</View>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  box: {
    width: 22,
    height: 22,
    borderRadius: RADIUS.sm,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { fontSize: TYPOGRAPHY.size.xs, lineHeight: 16, paddingTop: SPACING.sm },
  groupAction: { fontSize: TYPOGRAPHY.size.sm, fontWeight: '600', paddingHorizontal: SPACING.xs },
  groupActionBox: { flexShrink: 0 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACING.sm, paddingTop: SPACING.md },
  groupTitle: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  list: { gap: 1 },
  mark: { width: 22, alignItems: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm + 2,
    borderRadius: RADIUS.md,
  },
  rowCompact: { minHeight: CONTROL.lg },
  /** In an anchored menu: the menu's own inset highlight (`MENU`). */
  rowMenu: { borderRadius: MENU.rowRadius, paddingHorizontal: SPACING.lg },
  rowCount: { fontSize: TYPOGRAPHY.size.sm },
  rowDetail: { fontSize: TYPOGRAPHY.size.sm },
  rowLabel: { fontSize: TYPOGRAPHY.size.md },
  rowText: { flex: 1 },
  section: { gap: SPACING.xs },
  sectionLabel: { flexShrink: 1 },
  skeleton: { alignSelf: 'stretch', height: CONTROL.md, borderRadius: RADIUS.md },
  status: { gap: SPACING.md, paddingVertical: SPACING.lg, alignItems: 'flex-start' },
  statusText: { fontSize: TYPOGRAPHY.size.md },
})
