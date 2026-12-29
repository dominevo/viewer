/**
 * The detail's reason block for an unconfirmed (discarded) detection: why it
 * was discarded, the score against the bar (only the numbers that exist), how
 * many times it was seen, and — for an admin only — the "was it right?" label.
 */
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { commandErrorText } from '../../../lib/command-error-text.js'
import { hapticTap } from '../../../lib/haptics.js'
import { useIsAdmin } from '../../../data/use-me.js'
import { useLabelDiscarded } from '../../../data/use-label-discarded.js'
import { SectionLabel } from '../../ui/SectionLabel.js'
import { UnconfirmedBadge } from '../../../timeline/UnconfirmedMarks.js'
import {
  discardNumbers,
  discardReasonKey,
  type DiscardLabelValue,
  type DiscardView,
} from '../../../../shared/events/events-discard.js'

export const DISCARD_LABEL_TEST_ID = 'discard-label'

const LABELS: readonly { readonly value: DiscardLabelValue; readonly key: string }[] = [
  { value: 'was-real', key: 'v2.discard.wasReal' },
  { value: 'correct-discard', key: 'v2.discard.correctDiscard' },
]

export interface DiscardReasonBlockProps {
  readonly deviceId: number
  readonly trackId: string
  readonly discard: DiscardView
}

export function DiscardReasonBlock({ deviceId, trackId, discard }: DiscardReasonBlockProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const isAdmin = useIsAdmin()
  const labelling = useLabelDiscarded(deviceId, trackId, discard.label)
  const { score, bar } = discardNumbers(discard)
  return (
    <View testID="discard-reason" style={styles.root}>
      <SectionLabel style={styles.label}>{t('v2.discard.reasonTitle')}</SectionLabel>
      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        <UnconfirmedBadge discard={discard} />
        <Text style={[styles.reason, { color: colors.foreground }]}>{t(discardReasonKey(discard.reason))}</Text>
        {score !== undefined && bar !== undefined ? (
          <Text style={[styles.line, { color: colors.foregroundMuted }]}>{t('v2.discard.scoreVsBar', { score, bar })}</Text>
        ) : null}
        {discard.collapsedCount > 1 ? (
          <Text style={[styles.line, { color: colors.foregroundMuted }]}>
            {t('v2.discard.seenTimes', { count: discard.collapsedCount })}
          </Text>
        ) : null}
      </View>
      {isAdmin ? (
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Text style={[styles.reason, { color: colors.foreground }]}>{t('v2.discard.askTitle')}</Text>
          <Text style={[styles.line, { color: colors.foregroundMuted }]}>{t('v2.discard.askHint')}</Text>
          <View style={styles.buttons}>
            {LABELS.map(({ value, key }) => {
              const active = labelling.label === value
              return (
                <Pressable
                  key={value}
                  testID={`${DISCARD_LABEL_TEST_ID}-${value}`}
                  disabled={labelling.pending}
                  onPress={() => { hapticTap(); labelling.toggle(value) }}
                  accessibilityRole="radio"
                  aria-checked={active}
                  aria-disabled={labelling.pending}
                  style={[
                    styles.button,
                    {
                      backgroundColor: active ? colors.primary : colors.background,
                      borderColor: active ? colors.primary : colors.border,
                      opacity: labelling.pending ? 0.6 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.buttonText, { color: active ? colors.primaryForeground : colors.foreground }]}>
                    {t(key)}
                  </Text>
                </Pressable>
              )
            })}
          </View>
          {labelling.error !== null ? (
            <Text testID="discard-label-failed" style={[styles.line, { color: colors.danger }]}>
              {commandErrorText(t, labelling.error, t('v2.discard.labelFailed'))}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: SPACING.sm },
  label: { marginTop: SPACING.md },
  card: { gap: SPACING.xs, padding: SPACING.md, borderRadius: RADIUS.md },
  reason: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.medium },
  line: { fontSize: TYPOGRAPHY.size.xs },
  buttons: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.xs },
  button: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1 },
  buttonText: { fontSize: TYPOGRAPHY.size.sm, fontWeight: TYPOGRAPHY.weight.bold },
})
