/**
 * CameraStopCard — "the notifications of this camera", for this person alone: the same stop as the round
 * button of the camera controls (`useMyDeviceStopSwitch`). It never touches the alarm, nor a
 * destination shared with others. Not drawn on a hub that has no personal stop.
 */
import React from 'react'
import { Text } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import type { MyDeviceStopSwitch } from '../../data/use-my-device-stop.js'
import { commandErrorText } from '../../lib/command-error-text.js'
import { useTheme } from '../../theme/theme-provider.js'
import { TYPOGRAPHY } from '../../theme/tokens.js'

export function CameraStopCard({ stop }: { readonly stop: MyDeviceStopSwitch }): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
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
        last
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
    </Section>
  )
}
