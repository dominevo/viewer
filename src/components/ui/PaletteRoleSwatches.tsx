import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'

import { Check } from '../../lib/icons.js'
import { paletteRoleColor, type PaletteRoleId } from '../../theme/palette-roles.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, ICON, SPACING, controlHitSlop } from '../../theme/tokens.js'

export interface PaletteRoleChoice<Id extends string> {
  readonly id: Id
  /** The semantic role the swatch is painted with, in the active theme. */
  readonly role: PaletteRoleId
  /** The choice's name, read by the screen reader. */
  readonly label: string
}

export interface PaletteRoleSwatchesProps<Id extends string> {
  readonly choices: readonly PaletteRoleChoice<Id>[]
  readonly value: Id
  readonly onChange: (next: Id) => void
  readonly disabled?: boolean
  readonly testID?: string
}

/**
 * PaletteRoleSwatches — a row of colour dots, one per semantic palette role (`theme/palette-roles.ts`), the active one
 * ringed and ticked. The dots follow the theme, so a choice never holds a colour value: it holds a role. For a stored
 * highlight colour (a hex the user typed) use `ColorPickerRow`.
 */
export function PaletteRoleSwatches<Id extends string>({
  choices,
  value,
  onChange,
  disabled = false,
  testID,
}: PaletteRoleSwatchesProps<Id>): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.row} testID={testID}>
      {choices.map((choice) => {
        const active = choice.id === value
        const fill = paletteRoleColor(colors, choice.role)
        return (
          <Pressable
            key={choice.id}
            testID={testID === undefined ? undefined : `${testID}-${choice.id}`}
            onPress={() => onChange(choice.id)}
            disabled={disabled}
            hitSlop={controlHitSlop(CONTROL.md)}
            accessibilityRole="button"
            accessibilityLabel={choice.label}
            accessibilityState={{ selected: active, disabled }}
            style={[
              styles.dot,
              { backgroundColor: fill, borderColor: active ? colors.foreground : colors.border, opacity: disabled ? 0.4 : 1 },
            ]}
          >
            {active ? <Check size={ICON.md} color={colors.background} /> : null}
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.lg },
  dot: {
    width: CONTROL.md,
    height: CONTROL.md,
    borderRadius: CONTROL.md / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
