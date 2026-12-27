/**
 * What an alarm panel has to say beside its modes: that it cannot be read, what holds the arm back with the way past it,
 * who is left out while it is armed, and why a command failed. One set of lines for the row and the device page.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { ShieldAlert } from '../../../lib/icons.js'
import { useTheme } from '../../../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY } from '../../../theme/tokens.js'
import { bypassedLine, excludedLine, refusalText } from './alarm-text.js'
import { PillButton } from './control-atoms.js'
import type { AlarmCommands } from './use-alarm-commands.js'

export interface AlarmNotesProps {
  readonly panel: AlarmCommands
  readonly online: boolean
  readonly onArmAnyway: (label: string, refusalId: string) => void
  /** On a page of its own, not under a row's buttons: the lines start at the left and use the whole width. */
  readonly wide?: boolean
}

export function AlarmNotes({ panel, online, onArmAnyway, wide = false }: AlarmNotesProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { model } = panel
  const { state } = model
  // A page says the state in its headline.
  const transitional = !wide && (state === 'arming' || state === 'pending' || state === 'triggered')
  const note = wide ? styles.wideNote : styles.narrowNote
  return (
    <>
      {model.lookupUnknown ? (
        <Text style={[note, { color: colors.warning }]}>{t('v2.accessories.alarmLookupUnknown')}</Text>
      ) : null}
      {!wide && state === null && !panel.loading ? (
        <Text style={[note, { color: colors.warning }]}>{t('v2.accessories.alarmStateUnknown')}</Text>
      ) : null}
      {transitional ? (
        <Text style={[note, { color: state === 'arming' ? colors.foregroundMuted : colors.danger }]}>
          {t(`v2.accessories.alarmState.${state}`)}
        </Text>
      ) : null}
      {model.excluded.length > 0 ? (
        <Text style={[note, { color: colors.foregroundMuted }]}>
          {t('v2.accessories.alarmExcluded', { devices: excludedLine(model.excluded, t) })}
        </Text>
      ) : null}
      {model.bypassed.length > 0 ? (
        <Text testID="alarm-bypassed" style={[note, { color: colors.warning }]}>
          {t('v2.accessories.alarmBypassed', {
            count: model.bypassed.length,
            inputs: bypassedLine(model.bypassed, t),
          })}
        </Text>
      ) : null}
      {model.refusal !== null ? (
        <View style={[styles.refusal, wide ? styles.wide : styles.narrow, { borderColor: colors.warning }]}>
          <Text style={[note, { color: colors.foreground }]}>
            {refusalText(model.refusal.blocking, t)}
          </Text>
          {/* A warning override keeps its word: labelled, never icon-only. */}
          <PillButton
            label={t('v2.accessories.armAnyway')}
            icon={ShieldAlert}
            disabled={!online || panel.armBusy}
            haptic="action"
            onPress={() => {
              if (model.refusal !== null) onArmAnyway(t('v2.accessories.armAnyway'), model.refusal.refusalId)
            }}
          />
        </View>
      ) : null}
      {model.rejected !== null ? (
        <Text style={[note, { color: colors.danger }]}>
          {t(`v2.accessories.armAnywayRejected.${model.rejected}`)}
        </Text>
      ) : null}
      {model.outsideSchedule ? (
        <Text style={[note, { color: colors.danger }]}>{t('v2.accessories.alarmOutsideSchedule')}</Text>
      ) : null}
      {panel.problems.map((problem) => (
        <Text key={problem} style={[note, { color: colors.danger }]} accessibilityRole="alert">
          {problem}
        </Text>
      ))}
    </>
  )
}

const styles = StyleSheet.create({
  refusal: { borderWidth: 1, borderRadius: RADIUS.lg, padding: SPACING.sm, gap: SPACING.xs },
  narrow: { alignItems: 'flex-end', maxWidth: 280 },
  wide: { alignItems: 'flex-start', padding: SPACING.lg, gap: SPACING.md },
  narrowNote: { fontSize: 12, textAlign: 'right', maxWidth: 280 },
  wideNote: { fontSize: TYPOGRAPHY.size.sm },
})
