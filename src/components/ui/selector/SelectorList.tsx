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
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { SelectorLabels, SelectorOption, SelectorPresentation } from '@dominevo/ui-library/headless'

import { Check } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { CONTROL, RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { Button } from '../Button.js'
import { SectionLabel } from '../SectionLabel.js'
import { SkeletonBox } from '../SkeletonBox.js'
import {
  flattenSelectorOptions,
  selectorBody,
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
}

/** Draws the glyph an option's `iconId` names, in the given colour; `null` draws nothing. */
export type SelectorIconRenderer = (iconId: string, color: string) => React.ReactNode

const SKELETON_ROWS = 3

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

  return (
    <View>
      {visible.map((section) => (
        <View key={section.id} style={styles.section}>
          {section.hint !== undefined ? (
            <Text style={[styles.hint, { color: colors.foregroundSubtle }]}>{section.hint}</Text>
          ) : null}
          {section.title !== undefined &&
          selectorSectionTitleShown(presentation, sections.length, section.title, label) ? (
            <SectionLabel
              level="group"
              {...(kind === 'multi'
                ? { value: section.selected.length > 0 ? String(section.selected.length) : labels.all }
                : {})}
              style={styles.sectionLabel}
            >
              {section.title}
            </SectionLabel>
          ) : null}
          <View style={styles.list}>
            {flattenSelectorOptions(section.options).map(({ option, depth }) => (
              <SelectorRow
                key={option.value}
                kind={kind}
                option={option}
                depth={depth}
                selected={section.selected.includes(option.value)}
                compact={presentation === 'sheet'}
                {...(renderIcon !== undefined ? { renderIcon } : {})}
                onPress={() => onPick(section.id, option.value)}
                {...(testID !== undefined ? { testID: `${testID}-option-${option.value}` } : {})}
              />
            ))}
          </View>
        </View>
      ))}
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
  const { colors } = useTheme()
  const disabled = option.disabled === true
  const a11y = selectorRowAccessibility(kind, selected, disabled)
  const marked = selected && kind !== 'menu'
  const ink = disabled ? colors.foregroundDisabled : option.tone === 'danger' ? colors.danger : colors.foreground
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
      style={[
        styles.row,
        compact ? styles.rowCompact : null,
        depth > 0 ? { paddingLeft: SPACING.sm + depth * SPACING.xl } : null,
        { backgroundColor: marked ? colors.primary + '22' : 'transparent' },
      ]}
    >
      {option.iconId !== undefined && renderIcon !== undefined
        ? renderIcon(option.iconId, selected && kind !== 'menu' ? colors.primary : colors.foregroundMuted)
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
        <View style={[styles.box, { borderColor: selected ? colors.primary : colors.border }]}>
          {selected ? <Check size={14} color={colors.primary} /> : null}
        </View>
      ) : null}
      {kind === 'single' ? (
        <View style={styles.mark}>{selected ? <Check size={16} color={colors.primary} /> : null}</View>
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
  rowCount: { fontSize: TYPOGRAPHY.size.sm },
  rowDetail: { fontSize: TYPOGRAPHY.size.sm },
  rowLabel: { fontSize: TYPOGRAPHY.size.md },
  rowText: { flex: 1 },
  section: { gap: SPACING.xs },
  sectionLabel: { flexShrink: 1, marginTop: SPACING.sm },
  skeleton: { alignSelf: 'stretch', height: CONTROL.md, borderRadius: RADIUS.md },
  status: { gap: SPACING.md, paddingVertical: SPACING.lg, alignItems: 'flex-start' },
  statusText: { fontSize: TYPOGRAPHY.size.md },
})
