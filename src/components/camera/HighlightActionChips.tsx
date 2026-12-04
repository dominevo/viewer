/**
 * HighlightActionChips — the "React with" row of a highlight trigger: Border,
 * Vibration, Sound (planning#861). A set, not a choice: any combination, but the
 * last chip standing cannot be unticked (`toggleAction`), so a trigger never ends
 * up reacting with nothing.
 *
 * Vibration needs a haptic engine: on the web build and on an iPad its chip is
 * disabled and a one-line note says why.
 */
import React from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Vibrate, Volume2, Square } from '../../lib/icons.js'
import { FilterChip } from '../ui/FilterChip.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { hapticsAvailable } from '../../lib/haptics-support.js'
import { toggleAction, type HighlightAction } from '../../../shared/highlight-actions.js'

export interface HighlightActionChipsProps {
  readonly actions: readonly HighlightAction[]
  readonly onChange: (next: readonly HighlightAction[]) => void
}

export function HighlightActionChips({ actions, onChange }: HighlightActionChipsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const vibrationAvailable = hapticsAvailable()
  const chip = (action: HighlightAction, label: string, icon: typeof Square): React.JSX.Element => (
    <FilterChip
      label={label}
      icon={icon}
      active={actions.includes(action)}
      disabled={action === 'vibration' && !vibrationAvailable}
      onPress={() => onChange(toggleAction(actions, action))}
    />
  )
  return (
    <View>
      <Text style={[styles.caption, { color: colors.foregroundMuted }]}>
        {t('v2.gridBuilder.highlightReactWith')}
      </Text>
      <View style={styles.chips}>
        {chip('border', t('v2.gridBuilder.highlightActionBorder'), Square)}
        {chip('vibration', t('v2.gridBuilder.highlightActionVibration'), Vibrate)}
        {chip('sound', t('v2.gridBuilder.highlightActionSound'), Volume2)}
      </View>
      {vibrationAvailable ? null : (
        <Text style={[styles.note, { color: colors.foregroundSubtle }]}>
          {t(Platform.OS === 'web' ? 'v2.gridBuilder.highlightVibrationWebNote' : 'v2.gridBuilder.highlightVibrationNoHapticsNote')}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  caption: { fontSize: TYPOGRAPHY.size.sm, marginTop: SPACING.md, marginBottom: SPACING.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  note: { fontSize: TYPOGRAPHY.size.sm, marginTop: SPACING.sm },
})
