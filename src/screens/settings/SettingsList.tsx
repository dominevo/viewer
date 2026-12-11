/**
 * The list Settings opens with (planning#1118): an "App" group of the device-wide pages and a "Servers" group with
 * one row per saved server (status dot, name, "role · notifications", an "Active" pill on the current one), then
 * "Add server". A row opens its page; the screen decides whether that pushes (phone) or fills the right pane.
 */
import React from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../../app/ServerProvider.js'
import { serverTitle } from '../../apps/use-switch-to-server.js'
import { Badge } from '../../components/ui/Badge.js'
import { Row } from '../../components/ui/Row.js'
import { Section } from '../../components/ui/Section.js'
import { ServerScopeProvider, useServerScope } from '../../connection/server-scope.js'
import { ChevronRight, Plus } from '../../lib/icons.js'
import { notificationsSupported } from '../../notifications/native-support.js'
import { hubRegistrationView, notificationsRowState, NOTIFICATIONS_ROW_SUBTITLE_KEYS } from '../../notifications/notifications-row.js'
import { useNotificationsStore } from '../../notifications/notifications-store.js'
import { useRegistrationStatus } from '../../notifications/registration/runtime.js'
import { isAdminFrame } from '../../shell/admin-frame.js'
import { useActiveServerId } from '../../store/server-scope.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING } from '../../theme/tokens.js'
import { APP_PAGES, APP_PAGE_LABEL_KEYS, STATUS_KEYS, serversForList, statusDotLit, statusKind, type SettingsPage } from './settings-pages.js'

export interface SettingsListProps {
  readonly selected: SettingsPage | null
  readonly onOpen: (page: SettingsPage) => void
}

export function SettingsList({ selected, onOpen }: SettingsListProps): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const { servers, server } = useServer()
  return (
    <View style={{ gap: SPACING['2xl'] }} testID="settings-list">
      <Section title={t('v2.settingsHome.groupApp')} testID="settings-group-app">
        {APP_PAGES.map((id, i) => (
          <Row
            key={id}
            label={t(APP_PAGE_LABEL_KEYS[id])}
            onPress={() => onOpen({ kind: 'app', id })}
            selected={selected?.kind === 'app' && selected.id === id}
            last={i === APP_PAGES.length - 1}
            testID={`settings-app-${id}`}
          />
        ))}
      </Section>
      <Section title={t('v2.settingsHome.groupServers')} testID="settings-group-servers">
        {serversForList(servers, server?.id ?? null).map((saved, i, list) => (
          <ServerScopeProvider key={saved.id} serverId={saved.id}>
            <ServerRow
              serverId={saved.id}
              selected={selected?.kind === 'server' && selected.serverId === saved.id}
              onOpen={onOpen}
              last={isAdminFrame() && i === list.length - 1}
            />
          </ServerScopeProvider>
        ))}
        {/* Framed by the admin UI the admin owns the session: no new server (planning#1055). */}
        {isAdminFrame() ? null : (
          <Row icon={Plus} label={t('v2.servers.add')} onPress={() => router.push('/add-server')} last testID="settings-add-server" />
        )}
      </Section>
    </View>
  )
}

/** The notifications state of THIS phone at the active hub, or `null` where notifications cannot work. */
function useNotificationsStateKey(): string | null {
  const hubKey = useActiveServerId()
  const permission = useNotificationsStore((s) => s.permission)
  const enabled = useNotificationsStore((s) => s.enabled)
  const registration = useRegistrationStatus()
  if (!notificationsSupported()) return null
  return NOTIFICATIONS_ROW_SUBTITLE_KEYS[notificationsRowState(permission, enabled, hubRegistrationView(registration, hubKey))]
}

interface ServerRowProps {
  readonly serverId: string
  readonly selected: boolean
  readonly onOpen: (page: SettingsPage) => void
  /** Last row of the group: true only when no "Add server" row follows (admin frame). */
  readonly last: boolean
}

function ServerRow({ serverId, selected, onOpen, last }: ServerRowProps): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const scope = useServerScope()
  const notifications = useNotificationsStateKey()
  const { server } = scope
  if (server === null) return null
  const kind = statusKind(scope.reach)
  const role = scope.user === null ? null : scope.user.isAdmin ? t('v2.settings.roleAdmin') : t('v2.settings.roleViewer')
  // Only the active server's notification registration is known on this phone; another server's role is its own.
  const notificationsText = scope.active && notifications !== null ? t('v2.settingsHome.notificationsState', { state: t(notifications) }) : null
  const facts = [role, notificationsText].filter((part): part is string => part !== null).join(' · ')
  const subtitle = kind === 'connected' && facts !== '' ? facts : t(STATUS_KEYS[kind])
  return (
    <Row
      leading={
        <View
          style={{
            width: SPACING.md,
            height: SPACING.md,
            borderRadius: SPACING.md / 2,
            backgroundColor: statusDotLit(kind) ? colors.success : colors.foregroundDisabled,
          }}
        />
      }
      label={serverTitle(server)}
      description={subtitle}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
          {scope.active ? <Badge label={t('v2.servers.active')} tone="primary" size="sm" /> : null}
          <ChevronRight size={18} color={colors.foregroundSubtle} />
        </View>
      }
      onPress={() => onOpen({ kind: 'server', serverId })}
      selected={selected}
      last={last}
      testID={`settings-server-${serverId}`}
    />
  )
}
