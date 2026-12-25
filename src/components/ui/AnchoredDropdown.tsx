/**
 * AnchoredDropdown — THE select menu for the viewer.
 *
 * A compact card attached to the control that opened it (the occupancy
 * picker), not a full-screen bottom sheet and not a Modal centered on the
 * window. `SelectRow` and `OverlayPositionPicker` both render through this
 * so every selector in the app is the same component.
 *
 * Chrome lives in {@link AnchoredMenu}; this file is the single-value list.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Check } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { accentInk, CONTROL, MENU, menuHighlight, SPACING } from '../../theme/tokens.js'
import { AnchoredMenu } from './AnchoredMenu.js'
import type { AnchorRect, DropdownAlign, DropdownPlacement } from './dropdown-placement.js'

export interface AnchoredDropdownOption<T extends string | number> {
  readonly value: T
  readonly label: string
  readonly detail?: string
}

export interface AnchoredDropdownProps<T extends string | number> {
  readonly visible: boolean
  readonly onRequestClose: () => void
  readonly anchor: AnchorRect | null
  readonly options: readonly AnchoredDropdownOption<T>[]
  readonly value: T
  readonly onChange: (value: T) => void
  readonly align?: DropdownAlign
  readonly minWidth?: number
  /** Force above/below when the caller already knows (footer chip → above). */
  readonly preferredPlacement?: DropdownPlacement
}

const ROW_HEIGHT = CONTROL.lg
const DETAIL_EXTRA = 18

export function AnchoredDropdown<T extends string | number>({
  visible,
  onRequestClose,
  anchor,
  options,
  value,
  onChange,
  align = 'end',
  minWidth = 200,
  preferredPlacement,
}: AnchoredDropdownProps<T>): React.JSX.Element | null {
  const { colors, mode } = useTheme()
  const estimatedHeight = options.reduce(
    (sum, o) => sum + ROW_HEIGHT + (o.detail ? DETAIL_EXTRA : 0),
    2 * MENU.inset,
  )

  return (
    <AnchoredMenu
      visible={visible}
      onRequestClose={onRequestClose}
      anchor={anchor}
      align={align}
      fit
      minWidth={Math.max(minWidth, anchor?.width ?? 0)}
      estimatedHeight={estimatedHeight}
      preferredPlacement={preferredPlacement}
    >
      <View accessibilityRole="radiogroup">
        {options.map((option) => {
          const selected = option.value === value
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => {
                onChange(option.value)
                onRequestClose()
              }}
              style={({ pressed }) => [
                styles.row,
                { backgroundColor: pressed ? menuHighlight(mode) : 'transparent' },
              ]}
            >
              <View style={styles.rowText}>
                <Text
                  style={{
                    color: selected ? accentInk(mode) : colors.foreground,
                    fontSize: 14,
                    fontWeight: selected ? '600' : '500',
                  }}
                >
                  {option.label}
                </Text>
                {option.detail ? (
                  <Text style={{ color: colors.foregroundMuted, fontSize: 12 }} numberOfLines={2}>
                    {option.detail}
                  </Text>
                ) : null}
              </View>
              {selected ? <Check size={16} color={accentInk(mode)} /> : null}
            </Pressable>
          )
        })}
      </View>
    </AnchoredMenu>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    minHeight: ROW_HEIGHT,
    paddingVertical: SPACING.md,
    borderRadius: MENU.rowRadius,
  },
  rowText: { flexGrow: 1, flexShrink: 1, gap: 2 },
})
