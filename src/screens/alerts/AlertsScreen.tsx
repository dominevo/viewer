/**
 * Alerts — the Cameras app's own page of notifications (planning#1504): which cameras alert this person
 * and for what, the rules that watch several cameras, the alarm's rules, and the way to the
 * Notifications app for what is not about a camera. Where a rule goes is `alerts/alerts-model.ts`.
 */
import React, { useMemo } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { alarmRelation, buildAlertsOverview, camerasOfRule, type AlertsInput } from '../../alerts/alerts-model.js'
import { cameraCountWords, cameraLine, destinationWords, ruleLine, watchedWords } from '../../alerts/alert-words.js'
import { appLaunchPath } from '../../apps/app-launch-link.js'
import { sortRulesByName } from '../../components/notifications/rule-row.js'
import { ErrorState } from '../../components/ui/EmptyState.js'
import { KeyboardAwareScrollView } from '../../components/ui/KeyboardInset.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import type { NcViewerRule } from '../../data/notification-center.js'
import {
  useNcSetRuleEnabled,
  useNcSetSummaryRuleEnabled,
  useNcSummaryRules,
  useNcTimelapseRules,
} from '../../data/use-notification-center.js'
import { myDeviceStopState, useMyDeviceStops } from '../../data/use-my-device-stop.js'
import { Bell, Clapperboard, ScrollText, Shield, Video, VideoOff, type LucideIcon } from '../../lib/icons.js'
import { useTabScrollPadding } from '../../navigation/bottom-nav-inset.js'
import { cameraAlertsHref, ruleHref, summaryRuleHref, timelapseRuleHref } from '../../navigation/rule-routes.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SCREEN_GUTTER, SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { useRulesStripKey } from '../notifications/use-rules-strip-key.js'
import { AlertRuleRow } from './AlertRuleRow.js'
import { useAlerts } from './use-alerts.js'

export function AlertsScreen(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const bottomPadding = useTabScrollPadding(SPACING['3xl'])
  const alerts = useAlerts()
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }} testID="alerts-screen">
      <KeyboardAwareScrollView
        contentContainerStyle={{ paddingHorizontal: SCREEN_GUTTER, paddingTop: SPACING.xl, paddingBottom: bottomPadding, gap: SPACING.xl }}
      >
        {alerts.status === 'pending' ? <ActivityIndicator color={colors.foregroundMuted} testID="alerts-loading" /> : null}
        {alerts.status === 'failed' ? <ErrorState title={t('v2.alerts.loadFailed')} onRetry={alerts.retry} fill={false} testID="alerts-failed" /> : null}
        {alerts.status === 'ready' ? <AlertGroups input={alerts.input} alarmUnread={alerts.alarmUnread} /> : null}
        <ElsewhereSection />
      </KeyboardAwareScrollView>
    </View>
  )
}

function AlertGroups({ input, alarmUnread }: { readonly input: AlertsInput; readonly alarmUnread: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const { colors } = useTheme()
  const view = useMemo(() => buildAlertsOverview(input), [input])
  const stops = useMyDeviceStops()

  /** A camera that sends nothing says so first; what it would send stays readable after it. */
  const lineOf = (cameraId: number, rules: readonly NcViewerRule[]): string => {
    const stop = myDeviceStopState(stops, cameraId)
    const line = cameraLine(rules, t)
    if (stop.kind !== 'known' || (!stop.stopped && !stop.mutedForAll)) return line
    return `${t(stop.mutedForAll ? 'v2.alerts.mutedShort' : 'v2.alerts.stoppedShort')} · ${line}`
  }

  return (
    <>
      <Section title={t('v2.alerts.camerasTitle')} testID="alerts-cameras">
        {view.alerting.length === 0 ? <Row label={t('v2.alerts.noCameraAlerts')} last wrap /> : null}
        {view.alerting.map(({ camera, rules }, index) => (
          <Row
            key={camera.id}
            label={camera.name}
            description={lineOf(camera.id, rules)}
            icon={Video}
            onPress={() => router.push(cameraAlertsHref(camera.id))}
            last={index === view.alerting.length - 1}
            testID={`alerts-camera-${camera.id}`}
          />
        ))}
      </Section>

      {view.silent.length > 0 ? (
        <Section title={t('v2.alerts.silentTitle')} collapsible defaultCollapsed testID="alerts-silent">
          {view.silent.map((camera, index) => (
            <Row
              key={camera.id}
              label={camera.name}
              icon={Video}
              onPress={() => router.push(cameraAlertsHref(camera.id))}
              last={index === view.silent.length - 1}
              testID={`alerts-camera-${camera.id}`}
            />
          ))}
        </Section>
      ) : null}

      <SeveralSection rules={view.several} input={input} />

      {view.alarm.length > 0 ? (
        <Section title={t('v2.alerts.alarmTitle')} testID="alerts-alarm">
          {view.alarm.map((rule, index) => (
            <OverviewRule key={rule.id} rule={rule} input={input} icon={Shield} last={index === view.alarm.length - 1} />
          ))}
        </Section>
      ) : null}
      {alarmUnread ? (
        <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm, paddingHorizontal: SPACING.xs }} testID="alerts-alarm-unread">
          {t('v2.alerts.alarmUnread')}
        </Text>
      ) : null}
    </>
  )
}

interface OverviewRuleProps {
  readonly rule: NcViewerRule
  readonly input: AlertsInput
  readonly icon: LucideIcon
  readonly last: boolean
}

function OverviewRule({ rule, input, icon, last }: OverviewRuleProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const setEnabled = useNcSetRuleEnabled()
  return (
    <AlertRuleRow
      id={rule.id}
      name={rule.name}
      line={ruleLine({ rule, t, cameras: camerasOfRule(rule, input.cameras), sayOff: true })}
      icon={icon}
      enabled={rule.enabled}
      editable={!rule.readOnly}
      alarm={alarmRelation(rule, input.actions)}
      watched={watchedWords(rule, camerasOfRule(rule, input.cameras), t)}
      onOpen={() => router.push(ruleHref(rule.id))}
      onSetEnabled={(enabled) => setEnabled.mutateAsync({ ruleId: rule.id, enabled })}
      last={last}
    />
  )
}

/** The rules that watch several cameras, then the summaries and the timelapses, which have lists of their own on the hub. */
function SeveralSection({ rules, input }: { readonly rules: readonly NcViewerRule[]; readonly input: AlertsInput }): React.JSX.Element | null {
  const { t } = useTranslation()
  const router = useRouter()
  const summaries = useNcSummaryRules()
  const timelapses = useNcTimelapseRules()
  const setSummary = useNcSetSummaryRuleEnabled()
  const [, selectStrip] = useRulesStripKey()

  const summaryRules = sortRulesByName(summaries.data?.rules ?? [])
  const canAuthor = summaries.data?.canAuthor === true
  const timelapseRules = timelapses.data ?? []

  const openTimelapses = (): void => {
    const [only, ...others] = timelapseRules
    if (only !== undefined && others.length === 0) {
      router.push(timelapseRuleHref(only.id))
      return
    }
    selectStrip('timelapse')
    router.push('/notifications')
  }

  const rows: readonly ((last: boolean) => React.JSX.Element)[] = [
    ...rules.map((rule) => (last: boolean) => (
      <OverviewRule key={rule.id} rule={rule} input={input} icon={rule.delivery === 'system-event' ? VideoOff : Video} last={last} />
    )),
    ...summaryRules.map((rule) => (last: boolean) => (
      <AlertRuleRow
        key={rule.id}
        id={rule.id}
        name={rule.name}
        line={[
          ...(rule.enabled ? [] : [t('v2.alerts.ruleOff')]),
          t('v2.alerts.summary'),
          cameraCountWords(rule.deviceIds.length, t),
          destinationWords(rule.targets.length, t),
        ].join(' · ')}
        icon={ScrollText}
        enabled={rule.enabled}
        editable={!rule.readOnly && canAuthor}
        onOpen={() => router.push(summaryRuleHref(rule.id))}
        onSetEnabled={(enabled) => setSummary.mutateAsync({ ruleId: rule.id, enabled })}
        last={last}
      />
    )),
    ...(summaries.isError ? [(last: boolean) => <UnreadRow key="summary" name={t('v2.alerts.summary')} icon={ScrollText} retry={() => void summaries.refetch()} last={last} />] : []),
    ...(timelapseRules.length > 0
      ? [(last: boolean) => <Row key="timelapse" label={t('v2.alerts.timelapse')} value={String(timelapseRules.length)} icon={Clapperboard} onPress={openTimelapses} last={last} testID="alerts-timelapse" />]
      : []),
    ...(timelapses.isError ? [(last: boolean) => <UnreadRow key="timelapse-failed" name={t('v2.alerts.timelapse')} icon={Clapperboard} retry={() => void timelapses.refetch()} last={last} />] : []),
  ]
  if (rows.length === 0) return null
  return (
    <Section title={t('v2.alerts.severalTitle')} testID="alerts-several">
      {rows.map((draw, index) => draw(index === rows.length - 1))}
    </Section>
  )
}

function UnreadRow({ name, icon, retry, last }: { readonly name: string; readonly icon: LucideIcon; readonly retry: () => void; readonly last: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  return <Row label={name} icon={icon} error={t('v2.alerts.familyFailed')} onPress={retry} action last={last} />
}

/** What is not about a camera is not repeated here: it is in the Notifications app. */
function ElsewhereSection(): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  return (
    <Section title={t('v2.alerts.elsewhereTitle')} testID="alerts-elsewhere">
      <Row
        label={t('v2.alerts.elsewhereLabel')}
        description={t('v2.alerts.elsewhereHint')}
        icon={Bell}
        onPress={() => router.push(appLaunchPath('notifications', {}))}
        wrap
        last
        testID="alerts-notifications-app"
      />
    </Section>
  )
}
