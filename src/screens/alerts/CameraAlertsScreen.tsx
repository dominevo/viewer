/**
 * One camera in Alerts (planning#1504): what it alerts this person for, each rule with its switch, and
 * the person's own stop. A rule opens today's editor. A rule that covers more cameras says how many,
 * because its switch acts on all of them.
 */
import React, { useMemo } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { alarmRelation, camerasOfRule, isNotSentToMe, rulesOfCamera, type AlertCamera, type AlertsInput } from '../../alerts/alerts-model.js'
import { ruleLine, watchedWords } from '../../alerts/alert-words.js'
import { ScreenHeader } from '../../components/ScreenHeader.js'
import { ErrorState } from '../../components/ui/EmptyState.js'
import { KeyboardAwareScrollView } from '../../components/ui/KeyboardInset.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { useNcSetRuleEnabled } from '../../data/use-notification-center.js'
import { useMyDeviceStopSwitch } from '../../data/use-my-device-stop.js'
import { useZoneRefs } from '../../data/use-zones.js'
import { bottomNavFootprint } from '../../navigation/bottom-nav-metrics.js'
import { ruleHref } from '../../navigation/rule-routes.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { AlarmUnreadNote } from './AlarmUnreadNote.js'
import { AlertRuleRow } from './AlertRuleRow.js'
import { CameraStopCard } from './CameraStopCard.js'
import { useAlerts, type AlarmUnread } from './use-alerts.js'

export function CameraAlertsScreen({ deviceId }: { readonly deviceId: number }): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const alerts = useAlerts()
  const camera = alerts.status === 'ready' ? alerts.input.cameras.find((entry) => entry.id === deviceId) : undefined
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="camera-alerts-screen">
      <ScreenHeader title={camera?.name ?? t('nav.alerts')} {...(camera === undefined ? {} : { subtitle: t('nav.alerts') })} />
      <KeyboardAwareScrollView
        contentContainerStyle={{
          paddingHorizontal: SCREEN_GUTTER,
          paddingTop: SPACING.xl,
          // A stacked page: the frame draws the bottom bar over it.
          paddingBottom: SPACING['3xl'] + bottomNavFootprint({ visible: true, insetBottom: insets.bottom }),
          gap: SPACING.xl,
        }}
      >
        {alerts.status === 'pending' ? <ActivityIndicator color={colors.foregroundMuted} testID="alerts-loading" /> : null}
        {alerts.status === 'failed' ? <ErrorState title={t('v2.alerts.loadFailed')} onRetry={alerts.retry} fill={false} testID="alerts-failed" /> : null}
        {alerts.status === 'ready' && camera === undefined ? <ErrorState title={t('v2.alerts.cameraMissing')} fill={false} testID="alerts-camera-missing" /> : null}
        {alerts.status === 'ready' && camera !== undefined ? <CameraRules input={alerts.input} camera={camera} alarmUnread={alerts.alarmUnread} /> : null}
      </KeyboardAwareScrollView>
    </View>
  )
}

interface CameraRulesProps {
  readonly input: AlertsInput
  readonly camera: AlertCamera
  readonly alarmUnread: AlarmUnread | undefined
}

function CameraRules({ input, camera, alarmUnread }: CameraRulesProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const { colors } = useTheme()
  const setEnabled = useNcSetRuleEnabled()
  const stop = useMyDeviceStopSwitch(camera.id)
  const zones = useZoneRefs([camera.id])
  const rules = useMemo(() => rulesOfCamera(input, camera.id), [input, camera.id])
  const zoneNames = useMemo(() => new Map((zones.data ?? []).map((zone) => [zone.id, zone.name])), [zones.data])
  const still = stop.state.kind === 'known' && ((stop.asked ?? stop.state.stopped) || stop.state.mutedForAll)

  return (
    <>
      <View style={{ gap: SPACING.xl }}>
        <Section title={t('v2.alerts.rulesTitle')} testID="camera-alerts-rules">
          {rules.length === 0 ? <Row label={t('v2.alerts.noRules')} wrap last /> : null}
          {rules.map((rule, index) => (
            <AlertRuleRow
              key={rule.id}
              id={rule.id}
              name={rule.name}
              line={ruleLine({ rule, t, cameras: camerasOfRule(rule, input), zoneNames, notSent: isNotSentToMe(rule, input), sayOff: rule.readOnly })}
              enabled={rule.enabled}
              editable={!rule.readOnly}
              alarm={alarmRelation(rule, input.actions)}
              watched={watchedWords(rule, camerasOfRule(rule, input), t)}
              dimmed={still}
              onOpen={() => router.push(ruleHref(rule.id))}
              onSetEnabled={(enabled) => setEnabled.mutateAsync({ ruleId: rule.id, enabled })}
              last={index === rules.length - 1}
            />
          ))}
        </Section>
        {rules.some((rule) => !rule.readOnly) ? (
          <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm, paddingHorizontal: SPACING.xs }}>{t('v2.alerts.editHint')}</Text>
        ) : null}
      </View>
      {/* Said only where it can be put right: the switch of such a rule says the rest when it is pressed. */}
      {alarmUnread?.retry === undefined ? null : <AlarmUnreadNote unread={alarmUnread} />}
      <CameraStopCard deviceId={camera.id} stop={stop} />
    </>
  )
}
