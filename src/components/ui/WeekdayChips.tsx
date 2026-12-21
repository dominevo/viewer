/**
 * WeekdayChips — seven round chips, Monday to Sunday, one per weekday, several selectable (a repeat on
 * Tue and Thu). The letters come from `weekdayInitials` in the app's language and each chip is announced by
 * its full weekday name. Days are 0 = Monday .. 6 = Sunday. `min` keeps the last chip from being switched
 * off where "no weekday" means nothing.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { hapticTap } from '../../lib/haptics.js'
import { useDateLocale, weekdayInitials } from '../../lib/date-locale.js'
import { useTheme } from '../../theme/theme-provider.js'
import { CONTROL, controlHitSlop, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { toggleMember } from './chip-selection-model.js'

/** 0 = Monday .. 6 = Sunday. */
export const WEEKDAY_INDEXES: readonly number[] = [0, 1, 2, 3, 4, 5, 6]

export interface WeekdayChipsProps {
  readonly selected: readonly number[]
  readonly onChange: (next: readonly number[]) => void
  readonly min?: number
  readonly testID?: string
}

const MONDAY_ANCHOR_MS = Date.UTC(2026, 0, 5)

function weekdayNames(locale: string): readonly string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
  return WEEKDAY_INDEXES.map((i) => fmt.format(new Date(MONDAY_ANCHOR_MS + i * 86_400_000)))
}

export function WeekdayChips({ selected, onChange, min = 0, testID }: WeekdayChipsProps): React.JSX.Element {
  const { colors } = useTheme()
  const locale = useDateLocale()
  const initials = weekdayInitials(locale)
  const names = weekdayNames(locale)
  return (
    <View style={styles.row} testID={testID}>
      {WEEKDAY_INDEXES.map((day) => {
        const on = selected.includes(day)
        return (
          <Pressable
            key={day}
            accessibilityRole="button"
            accessibilityLabel={names[day]}
            accessibilityState={{ selected: on }}
            hitSlop={controlHitSlop(CONTROL.md)}
            onPress={() => {
              hapticTap()
              onChange(toggleMember(selected, day, WEEKDAY_INDEXES, min))
            }}
            style={[styles.chip, { backgroundColor: on ? colors.primary : colors.surface, borderColor: on ? colors.primary : colors.border }]}
          >
            <Text style={[styles.letter, { color: on ? colors.primaryForeground : colors.foregroundMuted }]}>{initials[day]}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: SPACING.sm },
  // Sized from the row: seven equal slots, round (square by aspectRatio), never wider than the touch floor.
  chip: { flex: 1, maxWidth: CONTROL.lg, aspectRatio: 1, borderRadius: CONTROL.lg / 2, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
})
