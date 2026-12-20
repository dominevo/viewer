import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { stepPill, type CreateStep } from '../create-flow.js'

export interface StepPillProps {
  readonly step: CreateStep
  readonly testID?: string
}

/** The "n / 4" pill of the create flow's header. */
export function StepPill({ step, testID }: StepPillProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { index, total } = stepPill(step)
  return (
    <View style={[styles.pill, { backgroundColor: colors.neutralFill }]} testID={testID}>
      <Text style={[styles.text, { color: colors.foregroundMuted }]}>{t('v2.widgets.create.step', { index, total })}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  pill: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill },
  text: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
})
