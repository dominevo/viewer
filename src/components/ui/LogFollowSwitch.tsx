/** The follow-the-tail switch of `LogView`, in both of its modes. */
import React from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface LogFollowSwitchProps {
  readonly following: boolean
  readonly onToggle: () => void
  /** As tall as the search field beside it. */
  readonly compact?: boolean
}

export function LogFollowSwitch({ following, onToggle, compact = false }: LogFollowSwitchProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const label = t('v2.kit.logs.follow', { defaultValue: 'Follow' })
  const ink = following ? colors.primaryForeground : colors.foregroundMuted
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: following }}
      aria-checked={following}
      onPress={onToggle}
      hitSlop={compact ? SPACING.sm : undefined}
      style={[styles.follow, compact ? styles.compact : null, { backgroundColor: following ? colors.primary : colors.surface, borderColor: colors.border }]}
    >
      <ArrowDown size={14} color={ink} />
      <Text style={[styles.text, { color: ink }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  follow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.lg, borderRadius: RADIUS.lg, borderWidth: StyleSheet.hairlineWidth },
  compact: { paddingVertical: 0, alignSelf: 'stretch' },
  text: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
})
