/**
 * MediaWatchlistButton — the "My list" toggle beside the Play button of a
 * series or movie: "+ My list" to add, "✓ In my list" once it is on the list.
 */
import React from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import { hapticTap } from '../../lib/haptics.js'
import { Check, Plus } from '../../lib/icons.js'
import { useTheme } from '../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface MediaWatchlistButtonProps {
  readonly on: boolean
  /** Asked for the state the press wants: `true` adds, `false` removes. */
  readonly onToggle: (next: boolean) => void
}

export function MediaWatchlistButton({ on, onToggle }: MediaWatchlistButtonProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const Icon = on ? Check : Plus
  const label = t(on ? 'media.watchlist.in' : 'media.watchlist.add')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      testID="media-watchlist-button"
      style={[styles.button, { borderColor: on ? colors.primary : colors.border }]}
      onPress={() => {
        hapticTap()
        onToggle(!on)
      }}
    >
      <Icon size={18} color={on ? colors.primary : colors.foreground} />
      <Text style={[styles.text, { color: on ? colors.primary : colors.foreground }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    height: 48,
    paddingHorizontal: SPACING.xl,
    borderRadius: RADIUS.xl,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.md,
  },
  text: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
})
