/** The power supply of a device: the switch that feeds it, and the two commands that cut the power, both confirmed. */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Button } from '../components/ui/Button.js'
import { Plug, Power, RotateCw } from '../lib/icons.js'
import { POWER_STATE_KEYS, powerToggleLabelKey, usePowerSourceControl } from '../power-source/use-power-source-control.js'
import { useTheme } from '../theme/theme-provider.js'
import { ICON, SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { HEADLINE_GLYPH, PageHeadline } from './PageHeadline.js'
import { PagePlaceholder } from './PagePlaceholder.js'
import { PageScroll } from './PageScroll.js'

export function PowerPage({ deviceId, mayAct }: { readonly deviceId: number; readonly mayAct: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const power = usePowerSourceControl(deviceId, 'device')
  const note = { color: colors.foregroundMuted }
  if (power.presence === 'pending') return <PagePlaceholder />
  if (power.presence === 'absent') return <Text style={[styles.note, note]}>{t('v2.powerSource.refused.noPowerSource')}</Text>
  const lit = power.state === 'on'
  return (
    <PageScroll testID="device-power-page">
      <PageHeadline icon={(ink) => <Plug size={HEADLINE_GLYPH} color={ink} />} tone={lit ? 'primary' : 'muted'} lit={lit} offline={false} title={t(POWER_STATE_KEYS[power.state])} subtitle={power.switchName ?? ''} />
      {mayAct ? (
        <>
          <View style={styles.line}>
            <Button grow size="xl" kind="neutral" icon={(ink) => <RotateCw size={ICON.lg} color={ink} />} label={t('v2.powerSource.restart')} disabled={power.inert && power.busy !== 'restart'} busy={power.busy === 'restart'} onPress={power.restart} testID="device-power-restart" />
            {power.reportsOnly ? null : (
              <Button grow size="xl" kind="neutral" icon={(ink) => <Power size={ICON.lg} color={ink} />} label={power.toggleAction === null ? t('v2.devicePage.powerUnknown') : t(powerToggleLabelKey(power.toggleAction))} disabled={(power.inert && power.busy !== 'toggle') || power.toggleAction === null} busy={power.busy === 'toggle'} onPress={power.toggle} testID="device-power-toggle" />
            )}
          </View>
          {power.state === 'on' ? <Text style={[styles.note, note]}>{t(power.reportsOnly ? 'v2.devicePage.restartAsks' : 'v2.devicePage.bothAsk')}</Text> : null}
        </>
      ) : null}
      {power.unreadable ? <Text style={[styles.note, note]}>{t('v2.powerSource.unreadable')}</Text> : null}
      {power.outcome === null ? null : (
        <Text accessibilityRole={power.outcome.failed ? 'alert' : undefined} testID="device-power-outcome" style={[styles.note, { color: power.outcome.failed ? colors.danger : colors.foregroundMuted }]}>
          {power.outcome.text}
        </Text>
      )}
    </PageScroll>
  )
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', gap: SPACING.md },
  note: { fontSize: TYPOGRAPHY.size.sm, paddingHorizontal: SPACING.sm },
})
