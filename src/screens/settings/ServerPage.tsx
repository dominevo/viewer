/**
 * The page of ONE saved server (planning#1118): everything that depends on a server, in one place.
 *
 *   header          — name, address, connection state; "Switch to this server" when it is not the active one.
 *   four tabs (planning#1129), the sections of each unchanged:
 *   Account         — who is signed in and the role, this phone as a device of the hub (background location), and
 *                     the two destructive entries — "Sign out of this server" (the server stays saved), "Remove
 *                     server from this phone".
 *   Security        — password, two-step verification, passkeys, linked accounts, active sessions, tokens, this
 *                     device's certificate (the sections of `screens/account/**`).
 *   Notifications   — the registration on/off for THIS hub and the "Test notification" panel.
 *   Network         — the hub's addresses and the route in use.
 *
 * The page is wrapped in a `ServerScopeProvider`: the account sections talk to THIS server's hub with ITS saved
 * session, active or not. The four sections that are bound to the live connection of the active server (tokens, the
 * device certificate, notifications, the personal device, the network) are read-only on any other server and say so
 * ("Switch to this server to change this"). A server that does not answer shows "not reachable", never a spinner.
 */
import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'

import { useServer } from '../../app/ServerProvider.js'
import { useConfirm, useNotice } from '../../components/ui/confirm.js'
import { Row } from '../../components/ui/Row.js'
import { SegmentedControl } from '../../components/ui/SegmentedControl.js'
import { Section } from '../../components/ui/Section.js'
import { serverDisplayName } from '../../connection/hub-origin.js'
import { ServerScopeProvider, useServerScope } from '../../connection/server-scope.js'
import { useSwitchToServer, serverTitle } from '../../apps/use-switch-to-server.js'
import { isAdminFrame } from '../../shell/admin-frame.js'
import { useScreenActive } from '../../hooks/use-screen-active.js'
import { Bell, TriangleAlert, LogOut, RefreshCcw, Server, Trash2, User } from '../../lib/icons.js'
import { notificationsSupported } from '../../notifications/native-support.js'
import { personalDeviceSupported } from '../../personal-device/native.js'
import { useTheme } from '../../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../../theme/tokens.js'
import { ThisDeviceSection, useThisDeviceSectionVisible } from '../account/ThisDeviceSection.js'
import { TokensSection } from '../account/tokens/TokensSection.js'
import { ActiveSessionsSection } from '../account/sign-in/ActiveSessionsSection.js'
import { LinkedAccountsSection } from '../account/sign-in/LinkedAccountsSection.js'
import { PasskeysSection } from '../account/sign-in/PasskeysSection.js'
import { PasswordSection } from '../account/sign-in/PasswordSection.js'
import { TotpSection } from '../account/sign-in/TotpSection.js'
import { NetworkSection } from './NetworkSection.js'
import { NotificationsSection } from './NotificationsSection.js'
import { PersonalDeviceSection } from './PersonalDeviceSection.js'
import { ReauthProvider } from './sign-in/ReauthSheet.js'
import { SettingsGrid } from './SettingsGrid.js'
import { SETTINGS_PATH, STATUS_KEYS, statusKind } from './settings-pages.js'
import { TestPushPanel } from './TestPushPanel.js'
import { SERVER_PAGE_TABS, serverPageTabLabelKey, type ServerPageTab } from './server-page-tabs.js'

export interface ServerPageProps {
  readonly serverId: string
}

export function ServerPage({ serverId }: ServerPageProps): React.JSX.Element {
  return (
    <ServerScopeProvider serverId={serverId}>
      <ServerPageBody />
    </ServerScopeProvider>
  )
}

/** The page without its scope provider: outside one the scope is the active server (specs mount this). */
export function ServerPageBody(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const scope = useServerScope()
  const switchTo = useSwitchToServer()
  const { server } = scope
  const status = statusKind(scope.reach)

  return (
    <View style={{ gap: SPACING['2xl'] }} testID="server-page">
      {server === null ? null : (
        <View style={{ gap: SPACING.xs, paddingHorizontal: SPACING.xs }}>
          <Text style={{ color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold }} numberOfLines={1}>
            {serverTitle(server)}
          </Text>
          <Text style={{ color: colors.foregroundMuted, fontSize: TYPOGRAPHY.size.sm }} numberOfLines={1} testID="server-page-status">
            {status === 'unknown' ? serverDisplayName(server.serverUrl) : `${serverDisplayName(server.serverUrl)} · ${t(STATUS_KEYS[status])}`}
          </Text>
        </View>
      )}
      {scope.active || server === null || isAdminFrame() ? null : (
        <Section>
          <Row icon={Server} label={t('v2.settingsHome.switchTo')} onPress={() => switchTo(server)} last testID="server-page-switch" />
        </Section>
      )}
      <ReachGate>
        <ServerTabs />
      </ReachGate>
    </View>
  )
}

/** The four tabs of a reachable server's page; the tab is a view choice, so it is local to the page. */
function ServerTabs(): React.JSX.Element {
  const { t } = useTranslation()
  const [tab, setTab] = useState<ServerPageTab>('account')
  return (
    <>
      <SegmentedControl<ServerPageTab>
        options={SERVER_PAGE_TABS.map((value) => ({ value, label: t(serverPageTabLabelKey(value)) }))}
        value={tab}
        onChange={setTab}
      />
      <ReauthProvider>
        {tab === 'account' ? (
          <SettingsGrid>
            <AccountSummary />
            <PersonalDeviceGroup />
          </SettingsGrid>
        ) : tab === 'security' ? (
          <SettingsGrid>
            <ActiveOnlySection title={t('v2.tokens.title')}>
              <TokensSection />
            </ActiveOnlySection>
            <PasswordSection />
            <TotpSection />
            <PasskeysSection />
            <LinkedAccountsSection />
            <ActiveSessionsSection collapsible />
            <ThisDeviceGroup />
          </SettingsGrid>
        ) : tab === 'notifications' ? (
          <SettingsGrid>
            <NotificationsGroup />
            <TestPushGroup />
          </SettingsGrid>
        ) : (
          <SettingsGrid>
            <NetworkGroup />
          </SettingsGrid>
        )}
      </ReauthProvider>
      {tab === 'account' ? <DangerGroup /> : null}
    </>
  )
}

/** A non-active server shows its sections only once its hub answered; the active one always does (as it always did). */
function ReachGate({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const { t } = useTranslation()
  const router = useRouter()
  const scope = useServerScope()
  const { server } = scope
  if (scope.active || scope.reach === 'reachable') return <>{children}</>
  if (scope.reach === 'checking' || scope.reach === 'unknown') {
    return (
      <Section>
        <Row icon={RefreshCcw} label={t('v2.settingsHome.checking')} last testID="server-page-checking" />
      </Section>
    )
  }
  if (scope.reach === 'signed-out') {
    return (
      <>
        <Section>
          <Row
            icon={TriangleAlert}
            label={t('v2.settingsHome.signedOutTitle')}
            description={t('v2.settingsHome.signedOutBody')}
            onPress={() => router.push({ pathname: '/add-server', params: { url: server?.serverUrl ?? '' } })}
            last
            testID="server-page-signed-out"
          />
        </Section>
        <DangerGroup />
      </>
    )
  }
  return (
    <>
      <Section>
        <Row
          icon={TriangleAlert}
          label={t('v2.settingsHome.unreachableTitle')}
          description={t('v2.settingsHome.unreachableBody')}
          testID="server-page-unreachable"
        />
        <Row icon={RefreshCcw} label={t('v2.settingsHome.retry')} onPress={scope.retry} last testID="server-page-retry" />
      </Section>
      <DangerGroup />
    </>
  )
}

/** Who is signed in on this server, and with which role. */
function AccountSummary(): React.JSX.Element {
  const { t } = useTranslation()
  const { user } = useServerScope()
  const role = user === null ? null : user.isAdmin ? t('v2.settings.roleAdmin') : t('v2.settings.roleViewer')
  return (
    <Section title={t('v2.apps.account')}>
      <Row
        icon={User}
        label={user === null ? t('v2.settings.accountUnknown') : user.username}
        value={role ?? undefined}
        last
        testID="server-page-account"
      />
    </Section>
  )
}

/** A section bound to the live connection of the active server: on another server it is read-only and says so. */
function ActiveOnlySection({ title, children }: { readonly title: string; readonly children: React.ReactNode }): React.JSX.Element {
  const { t } = useTranslation()
  const { active, server } = useServerScope()
  const switchTo = useSwitchToServer()
  if (active) return <>{children}</>
  return (
    <Section title={title}>
      <Row
        label={t('v2.settingsHome.switchToChange')}
        onPress={server === null ? undefined : () => switchTo(server)}
        last
        testID="server-page-read-only"
      />
    </Section>
  )
}

function ThisDeviceGroup(): React.JSX.Element | null {
  const { t } = useTranslation()
  // The certificate is read from the live enrolment of the active server; on another server there is no way to ask.
  return (
    <ActiveOnlySection title={t('v2.device.title')}>
      <ThisDeviceActive />
    </ActiveOnlySection>
  )
}

function ThisDeviceActive(): React.JSX.Element | null {
  const visible = useThisDeviceSectionVisible()
  return visible ? <ThisDeviceSection /> : null
}

function NotificationsGroup(): React.JSX.Element {
  const { t } = useTranslation()
  if (!notificationsSupported()) {
    return (
      <Section title={t('v2.settingsHome.notificationsTitle')}>
        <Row icon={Bell} label={t('v2.serverPage.notificationsUnsupported')} last testID="server-page-notifications-unsupported" />
      </Section>
    )
  }
  return (
    <ActiveOnlySection title={t('v2.settingsHome.notificationsTitle')}>
      <NotificationsSection title={t('v2.settingsHome.notificationsTitle')} />
    </ActiveOnlySection>
  )
}

/** The test push goes to this phone through the active hub's connection: nothing to show for a saved other server. */
function TestPushGroup(): React.JSX.Element | null {
  const { t } = useTranslation()
  if (!notificationsSupported()) return null
  return (
    <ActiveOnlySection title={t('v2.testPush.title')}>
      <TestPushPanel />
    </ActiveOnlySection>
  )
}

function PersonalDeviceGroup(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { server } = useServerScope()
  if (!personalDeviceSupported()) return null
  return (
    <ActiveOnlySection title={t('v2.personalDevice.section', { hub: server === null ? '' : serverTitle(server) })}>
      <PersonalDeviceSection notifications={false} />
    </ActiveOnlySection>
  )
}

function NetworkGroup(): React.JSX.Element {
  const { t } = useTranslation()
  const screenActive = useScreenActive()
  return (
    <ActiveOnlySection title={t('v2.settings.network')}>
      <NetworkSection active={screenActive} />
    </ActiveOnlySection>
  )
}

/** Two separate entries: ending the session keeps the server saved; removing it forgets it on this phone. */
function DangerGroup(): React.JSX.Element | null {
  const { t } = useTranslation()
  const router = useRouter()
  const confirm = useConfirm()
  const notice = useNotice()
  const { removeServer } = useServer()
  const scope = useServerScope()
  const { server } = scope
  // Framed by the admin UI the admin owns the session: no sign-out, no removal (planning#1055).
  if (server === null || isAdminFrame()) return null
  const name = serverTitle(server)

  const signOut = (): void => {
    void confirm({
      title: t('v2.settingsHome.signOutConfirmTitle', { name }),
      message: t('v2.settingsHome.signOutConfirmBody'),
      confirmLabel: t('v2.userMenu.signOut'),
      destructive: true,
    }).then((ok) => {
      if (ok) void scope.signOut().then((outcome) => outcome === 'failed' && notice({ title: t('v2.settingsHome.signOutIncomplete') }))
    })
  }

  const remove = (): void => {
    void confirm({
      title: t('v2.servers.removeConfirmTitle', { name }),
      message: scope.active ? t('v2.servers.removeActiveConfirmBody') : t('v2.servers.removeConfirmBody'),
      confirmLabel: t('v2.servers.remove_cta'),
      destructive: true,
    }).then((ok) => {
      if (!ok) return
      // The active server's removal signs the app out: the sign-in gate takes over from there.
      void removeServer(server.id).then(() => (scope.active ? undefined : router.replace(SETTINGS_PATH)))
    })
  }

  return (
    <Section testID="server-page-danger">
      {scope.reach === 'signed-out' ? null : (
        <Row icon={LogOut} label={t('v2.settingsHome.signOut')} onPress={signOut} danger testID="server-page-sign-out" />
      )}
      <Row icon={Trash2} label={t('v2.settingsHome.remove')} onPress={remove} danger last testID="server-page-remove" />
    </Section>
  )
}
