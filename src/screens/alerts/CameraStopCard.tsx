/**
 * CameraStopCard — "the notifications of this camera", for this person alone: the same stop as the round
 * button of the camera controls (`useMyDeviceStopSwitch`). It never touches the alarm, nor a
 * destination shared with others. Not drawn on a hub that has no personal stop. A camera muted for the
 * whole house has nothing to switch here: an administrator gets the button that undoes it.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../../components/ui/Button.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { useIsAdmin } from '../../data/use-me.js'
import { useUnmuteForEveryone, type MyDeviceStopSwitch } from '../../data/use-my-device-stop.js'
import { commandErrorText } from '../../lib/command-error-text.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'

export interface CameraStopCardProps {
  readonly deviceId: number
  readonly stop: MyDeviceStopSwitch
}

export function CameraStopCard({ deviceId, stop }: CameraStopCardProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const isAdmin = useIsAdmin()
  const { state, asked, error } = stop
  if (state.kind === 'unsupported' || state.kind === 'pending') return null
  if (state.kind === 'failed') {
    return (
      <Section>
        <Row label={t('v2.alerts.stopLabel')} error={t('v2.alerts.stopReadFailed')} onPress={stop.retry} action wrap last testID="alerts-stop-failed" />
      </Section>
    )
  }
  const stopped = asked ?? state.stopped
  const undoes = state.mutedForAll && isAdmin
  const hint = state.mutedForAll ? 'v2.alerts.mutedForAll' : stopped ? 'v2.alerts.stopHintStopped' : 'v2.alerts.stopHint'
  return (
    <Section>
      {/* save-discard: one switch that acts at once for the person who presses it; the hub's state is read again after it. */}
      <ToggleRow
        label={t('v2.alerts.stopLabel')}
        description={t(hint)}
        value={!stopped && !state.mutedForAll}
        disabled={asked !== undefined || state.mutedForAll}
        opacity={1}
        onValueChange={(on) => stop.setStopped(!on)}
        haptic="action"
        last={!undoes}
        switchTestID="alerts-stop-switch"
        switchAccessibilityLabel={t('v2.alerts.stopLabel')}
        detail={
          error === null ? undefined : (
            <Text testID="alerts-stop-error" style={{ color: colors.danger, fontSize: TYPOGRAPHY.size.sm }}>
              {commandErrorText(t, error, t('v2.alerts.stopWriteFailed', { error: error.message }))}
            </Text>
          )
        }
      />
      {undoes ? <UnmuteForEveryoneButton deviceId={deviceId} /> : null}
    </Section>
  )
}

function UnmuteForEveryoneButton({ deviceId }: { readonly deviceId: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { pending, error, unmute } = useUnmuteForEveryone(deviceId)
  return (
    <View style={styles.undo}>
      <Button kind="secondary" label={t('v2.alerts.unmuteForAll')} onPress={unmute} busy={pending} testID="alerts-unmute-all" />
      {error === null ? null : (
        <Text testID="alerts-unmute-error" style={{ color: colors.danger, fontSize: TYPOGRAPHY.size.sm }}>
          {commandErrorText(t, error, t('v2.alerts.stopWriteFailed', { error: error.message }))}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  undo: { paddingHorizontal: SPACING.xl, paddingVertical: SPACING.lg, gap: SPACING.md, alignItems: 'flex-start' },
})
