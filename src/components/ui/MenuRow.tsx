/**
 * MenuRow — the ONE row of a menu, in a card or in a sheet (`RowsMenu`): icon, fixed gap, label
 * left-aligned, trailing slot, one height and padding. A destructive row
 * changes colour and nothing else. The pressed row is an inset highlight,
 * concentric with the menu card (`MENU`).
 *
 * The layout lives on an inner `View`, never on the `Pressable`: a row can be
 * wrapped by a `TabTrigger asChild`, which re-styles its child, and a layout
 * set on the pressable was replaced there (the label jumped to the far right
 * on the Settings row only). The inner view cannot be touched by the wrapper.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import type { LucideIcon } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, CONTROL, dangerInk, MENU, menuHighlight, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface MenuRowProps {
  /** The row's glyph. Omit when `leading` draws the icon (an app's own image). */
  readonly icon?: LucideIcon
  /** A drawn leading icon, in place of `icon` (the caller sizes it to `MENU_ROW_ICON_SIZE`). */
  readonly leading?: React.ReactNode
  readonly label: string
  /** A second, muted line under the label (the merged user row names its server there). */
  readonly description?: string
  readonly onPress: () => void
  /** Colours the row as destructive; the structure is unchanged. */
  readonly destructive?: boolean
  /** Right-hand adornment (a check mark). */
  readonly trailing?: React.ReactNode
  readonly selected?: boolean
  readonly testID?: string
  /** Drawn dimmed and inert (an action this item cannot offer now). */
  readonly disabled?: boolean
  /** The row is an ANSWER (`selected` says whether it is ticked): one of several, or one that is on by itself. */
  readonly answer?: 'one' | 'many'
  /** A long label takes more lines instead of being cut: a cut answer cannot be told from its neighbour. */
  readonly wrap?: boolean
}

const ANSWER_ROLE = { one: 'radio', many: 'checkbox' } as const

export const MENU_ROW_ICON_SIZE = 18

export function MenuRow({ icon: Icon, leading, label, description, onPress, destructive = false, trailing, selected, testID, disabled = false, answer, wrap = false }: MenuRowProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const ticked = answer !== undefined && selected === true
  const ink = disabled ? colors.foregroundDisabled : destructive ? dangerInk(mode) : ticked ? accentInk(mode) : colors.foreground
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={answer === undefined ? 'menuitem' : ANSWER_ROLE[answer]}
      accessibilityState={selected === undefined && !disabled ? undefined : { ...(selected === undefined ? {} : answer === undefined ? { selected } : { checked: selected }), disabled }}
      aria-checked={answer === undefined ? undefined : selected === true}
    >
      {({ pressed }) => (
        <View style={[styles.row, pressed ? { backgroundColor: menuHighlight(mode) } : null]} testID={testID === undefined ? undefined : `${testID}-row`}>
          {leading ?? (Icon === undefined ? null : <Icon size={MENU_ROW_ICON_SIZE} color={disabled || destructive ? ink : colors.foregroundMuted} />)}
          <View style={styles.text}>
            <Text numberOfLines={wrap ? undefined : 1} style={[styles.label, ticked ? styles.ticked : null, { color: ink }]}>
              {label}
            </Text>
            {description === undefined || description === '' ? null : (
              <Text numberOfLines={wrap ? undefined : 1} style={[styles.description, { color: colors.foregroundMuted }]}>
                {description}
              </Text>
            )}
          </View>
          {trailing === undefined ? null : <View style={styles.trailing}>{trailing}</View>}
        </View>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: SPACING.lg,
    paddingHorizontal: SPACING.xl,
    minHeight: CONTROL.lg,
    paddingVertical: SPACING.md,
    borderRadius: MENU.rowRadius,
  },
  // Grown, not `flex: 1`: a zero basis would give a menu sized to its entries nothing to measure.
  text: { flexGrow: 1, flexShrink: 1, gap: 1 },
  // A browser shrinks a bare glyph beside a description that wraps.
  trailing: { flexShrink: 0 },
  ticked: { fontWeight: TYPOGRAPHY.weight.medium },
  description: { fontSize: TYPOGRAPHY.size.sm, textAlign: 'left' },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.regular, textAlign: 'left' },
})
