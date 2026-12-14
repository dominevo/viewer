/**
 * MenuRow — the ONE row of an anchored menu: icon, fixed gap, label
 * left-aligned, trailing slot, one height and padding. A destructive row
 * changes colour and nothing else.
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
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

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
}

export const MENU_ROW_ICON_SIZE = 18

export function MenuRow({ icon: Icon, leading, label, description, onPress, destructive = false, trailing, selected, testID, disabled = false }: MenuRowProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="menuitem"
      accessibilityState={selected === undefined && !disabled ? undefined : { ...(selected !== undefined ? { selected } : {}), disabled }}
    >
      <View style={styles.row} testID={testID === undefined ? undefined : `${testID}-row`}>
        {leading ?? (Icon === undefined ? null : <Icon size={MENU_ROW_ICON_SIZE} color={disabled ? colors.foregroundDisabled : destructive ? colors.danger : colors.foregroundMuted} />)}
        <View style={styles.text}>
          <Text numberOfLines={1} style={[styles.label, { color: disabled ? colors.foregroundDisabled : destructive ? colors.danger : colors.foreground }]}>
            {label}
          </Text>
          {description === undefined || description === '' ? null : (
            <Text numberOfLines={1} style={[styles.description, { color: colors.foregroundMuted }]}>
              {description}
            </Text>
          )}
        </View>
        {trailing}
      </View>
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
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
  },
  text: { flex: 1, gap: 1 },
  description: { fontSize: TYPOGRAPHY.size.sm, textAlign: 'left' },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.regular, textAlign: 'left' },
})
