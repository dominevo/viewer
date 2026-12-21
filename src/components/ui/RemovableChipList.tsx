/**
 * RemovableChipList — a wrapping row of chips, each with an × that removes it ("1 day before ×",
 * "1 hour before ×"). For a list the person builds up one item at a time; an add control sits beside or
 * under it and is the caller's. Purely presentational: the caller owns the list.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticTap } from '../../lib/haptics.js'
import { X } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, ICON, RADIUS, SPACING, TYPOGRAPHY, controlHitSlop } from '../../theme/tokens.js'

export interface RemovableChip {
  readonly id: string
  readonly label: string
}

export interface RemovableChipListProps {
  readonly chips: readonly RemovableChip[]
  readonly onRemove: (id: string) => void
  /** The accessible name of a chip's ×: "Remove 1 day before". */
  readonly removeLabel: (chip: RemovableChip) => string
  readonly testID?: string
}

export function RemovableChipList({ chips, onRemove, removeLabel, testID }: RemovableChipListProps): React.JSX.Element | null {
  const { colors } = useTheme()
  if (chips.length === 0) return null
  return (
    <View style={styles.wrap} testID={testID}>
      {chips.map((chip) => (
        <View key={chip.id} style={[styles.chip, { backgroundColor: colors.surfaceHover }]}>
          <Text style={[styles.label, { color: colors.foreground }]}>{chip.label}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={removeLabel(chip)}
            hitSlop={controlHitSlop(CONTROL.sm)}
            onPress={() => {
              hapticTap()
              onRemove(chip.id)
            }}
          >
            <X size={ICON.sm} color={colors.foregroundMuted} />
          </Pressable>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  chip: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, borderRadius: RADIUS.pill, paddingVertical: SPACING.md, paddingLeft: SPACING.xl, paddingRight: SPACING.lg },
  label: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})
