/**
 * SwatchGrid — a grid of round colour swatches, one ringed and ticked. The colours are THEME tokens the
 * caller resolves (`colors.info`, …), so a swatch reads in light and dark alike; the grid never holds a hex.
 * Each swatch is announced by its `label`.
 */
import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { hapticTap } from '../../lib/haptics.js'
import { Check } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { ICON, SPACING } from '../../theme/tokens.js'

export interface Swatch<T extends string> {
  readonly id: T
  readonly color: string
  readonly label: string
}

export interface SwatchGridProps<T extends string> {
  readonly swatches: readonly Swatch<T>[]
  readonly selected: T | undefined
  readonly onSelect: (id: T) => void
  readonly testID?: string
}

const SWATCH = 52
const RING = 3

export function SwatchGrid<T extends string>({ swatches, selected, onSelect, testID }: SwatchGridProps<T>): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <View style={styles.grid} testID={testID}>
      {swatches.map((swatch) => {
        const on = swatch.id === selected
        return (
          <View key={swatch.id} style={styles.cell}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={swatch.label}
            accessibilityState={{ selected: on }}
            onPress={() => {
              hapticTap()
              onSelect(swatch.id)
            }}
            style={[styles.ring, { borderColor: on ? colors.foreground : 'transparent' }]}
          >
            <View style={[styles.swatch, { backgroundColor: swatch.color }]}>{on ? <Check size={ICON.lg} color={colors.mediaBlack} /> : null}</View>
          </Pressable>
          </View>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SPACING.xl },
  cell: { width: '25%', alignItems: 'center' },
  ring: { width: SWATCH + 2 * RING + 2, height: SWATCH + 2 * RING + 2, borderRadius: (SWATCH + 2 * RING + 2) / 2, borderWidth: RING - 1, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: SWATCH, height: SWATCH, borderRadius: SWATCH / 2, alignItems: 'center', justifyContent: 'center' },
})
