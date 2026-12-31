/**
 * Settings → server → Notifications on Android (planning#1756): the doorbell calls switch, in the place of the
 * iPhone's notifications switch. The phone receives calls only.
 */
import React, { useEffect } from 'react'
import { Linking } from 'react-native'
import { useTranslation } from 'react-i18next'

import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { useAppForeground } from '../../hooks/use-screen-active.js'
import { Bell, BellRing } from '../../lib/icons.js'
import { log } from '../../lib/logger.js'
import { doorbellCallsView, useDoorbellCalls, type DoorbellCallsView } from '../../notifications/doorbell-calls.js'
import { syncPushRegistration, useCallPushOutcome, useRegistrationStatus } from '../../notifications/registration/runtime.js'
import { useActiveServerId } from '../../store/server-scope.js'

const REASON_KEYS = {
  'not-supported': 'v2.doorbellCalls.notSupported',
  'hub-not-supported': 'v2.doorbellCalls.hubNotSupported',
  'not-configured': 'v2.doorbellCalls.notConfigured',
  unreachable: 'v2.doorbellCalls.unreachable',
  refused: 'v2.doorbellCalls.refused',
  'no-secure-hardware': 'v2.doorbellCalls.noSecureHardware',
  'no-google-services': 'v2.doorbellCalls.noGoogleServices',
} as const

const STATE_KEYS = {
  off: 'v2.doorbellCalls.off',
  on: 'v2.doorbellCalls.on',
  pending: 'v2.doorbellCalls.pending',
} as const

function descriptionKey(view: DoorbellCallsView): string {
  if (view.kind === 'blocked') return REASON_KEYS[view.reason]
  if (view.kind === 'notifications-blocked') return 'v2.doorbellCalls.notificationsBlocked'
  return STATE_KEYS[view.kind]
}

const warn = (e: unknown): void => log.warn('notifications', 'doorbell calls switch failed', { error: e instanceof Error ? e.message : String(e) })

export function DoorbellCallsSection({ title }: { readonly title: string }): React.JSX.Element {
  const { t } = useTranslation()
  const foreground = useAppForeground()
  const hubKey = useActiveServerId()
  const enabled = useDoorbellCalls((s) => s.enabled)
  const readiness = useDoorbellCalls((s) => s.readiness)
  const isDenied = useDoorbellCalls((s) => s.isDenied)
  const refresh = useDoorbellCalls((s) => s.refresh)
  const turnOn = useDoorbellCalls((s) => s.turnOn)
  const turnOff = useDoorbellCalls((s) => s.turnOff)
  const registration = useRegistrationStatus()
  const last = useCallPushOutcome()

  // Permissions may have changed in the system settings while the app was away.
  useEffect(() => {
    if (foreground) void refresh().then(() => syncPushRegistration()).catch(warn)
  }, [foreground, refresh, hubKey])

  const view = doorbellCallsView({
    enabled: enabled === true,
    readiness,
    isDenied,
    outcome: last.hubKey === hubKey ? last.outcome : null,
    isRegistered: registration.hubKey === hubKey && registration.state.kind === 'registered',
  })
  const needsFullScreen = enabled === true && view.kind !== 'notifications-blocked' && readiness?.fullScreenAllowed === false

  return (
    <Section title={title} testID="doorbell-calls-section">
      <ToggleRow
        icon={Bell}
        label={t('v2.doorbellCalls.label')}
        description={enabled === null ? undefined : t(descriptionKey(view))}
        value={enabled === true && view.kind !== 'notifications-blocked'}
        onValueChange={(next) => {
          // Blocked by the system: only its settings can change that, and the app asks once.
          if (view.kind === 'notifications-blocked') void Linking.openSettings().catch(warn)
          else void (next ? turnOn() : turnOff()).catch(warn)
        }}
        disabled={enabled === null}
        switchTestID="doorbell-calls-switch"
        last={!needsFullScreen}
      />
      {needsFullScreen ? (
        <Row
          icon={BellRing}
          label={t('v2.doorbellCalls.fullScreen')}
          description={t('v2.doorbellCalls.fullScreenHint')}
          onPress={() => void import('dominevo-push-kit').then((kit) => kit.openFullScreenIntentSettings()).catch(warn)}
          last
          testID="doorbell-calls-full-screen"
        />
      ) : null}
    </Section>
  )
}
