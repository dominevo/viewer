/**
 * Settings → App → Notifications: one row, "Receive notifications".
 *
 * Turning it ON opens the pre-permission screen (the system dialog is asked
 * there, never at first launch). Turning it OFF only forgets the local flag:
 * iOS cannot revoke a grant from inside the app.
 */
import React, { useEffect } from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Bell } from '../../lib/icons.js'
import { ToggleRow } from '../../components/ui/ToggleRow.js'
import { Section } from '../../components/ui/Section.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { useAppForeground } from '../../hooks/use-screen-active.js'
import { notificationsSupported } from '../../notifications/native-support.js'
import { hubRegistrationView, notificationsRowState, NOTIFICATIONS_ROW_SUBTITLE_KEYS } from '../../notifications/notifications-row.js'
import { useNotificationsStore } from '../../notifications/notifications-store.js'
import type { RegistrationState } from '../../notifications/registration/coordinator.js'
import { registrationStatusKey } from '../../notifications/registration/status-line.js'
import { syncPushRegistration, useRegistrationStatus } from '../../notifications/registration/runtime.js'

const NOT_REGISTERED: RegistrationState = { kind: 'not-registered' }

export const NOTIFICATIONS_PERMISSION_ROUTE = '/notifications-permission'

export interface NotificationsSectionProps {
  /** The section title; "Notifications" by default. */
  readonly title?: string
  /** Rows under the switch (the server page's "Test notification" slot); the switch is then not the last row. */
  readonly slot?: React.ReactNode
}

/** Renders only where notifications can work: iOS with the native module in the binary. */
export function NotificationsSection({ title, slot }: NotificationsSectionProps = {}): React.JSX.Element | null {
  const { t } = useTranslation()
  return notificationsSupported() ? (
    <Section title={title ?? t('v2.notifications.section')} testID="notifications-section">
      <NotificationsToggleRow last={slot === undefined || slot === null} />
      {slot}
    </Section>
  ) : null
}

/** The switch itself, for a section that is not this one (the personal-device section carries it too). */
export function NotificationsToggleRow({ last = false }: { readonly last?: boolean }): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const foreground = useAppForeground()
  const hubKey = useActiveServerId()
  const permission = useNotificationsStore((s) => s.permission)
  const enabled = useNotificationsStore((s) => s.enabled)
  const refresh = useNotificationsStore((s) => s.refresh)
  const disable = useNotificationsStore((s) => s.disable)

  // Re-read on mount and whenever the app comes back: the permission may have
  // been changed in the phone's Settings in between.
  useEffect(() => {
    if (foreground) void refresh().then(() => syncPushRegistration())
  }, [foreground, refresh, hubKey])
  const registrationStatus = useRegistrationStatus()
  const registration = registrationStatus.hubKey === hubKey ? registrationStatus.state : NOT_REGISTERED

  const state = notificationsRowState(permission, enabled, hubRegistrationView(registrationStatus, hubKey))
  const status = registrationStatusKey(registration)
  const description =
    state === 'on'
      ? `${t(NOTIFICATIONS_ROW_SUBTITLE_KEYS[state])} · ${t(status.key, { reason: status.reason ? t(`v2.notifications.regReason_${status.reason}`) : '' })}`
      : t(NOTIFICATIONS_ROW_SUBTITLE_KEYS[state])

  return (
      <ToggleRow
        icon={Bell}
        label={t('v2.notifications.rowLabel')}
        description={description}
        value={state === 'on'}
        onValueChange={(next) => {
          if (!next) void disable()
          // Allowed and on, but this hub does not know the phone: registering here needs no new permission.
          else if (state === 'unregistered') void syncPushRegistration()
          else router.push(NOTIFICATIONS_PERMISSION_ROUTE)
        }}
        switchTestID="notifications-switch"
        last={last}
      />
  )
}
