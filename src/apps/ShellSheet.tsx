/**
 * ShellSheet — the ONE sheet the shell opens from the avatar. On a phone (`full`) it holds the
 * Activity centre (only while it has something to show: `ActivitySection`), the apps the hub offered
 * (a horizontal band of tiles, `ShellAppBand`), then General settings and the account rows; beside the
 * rail (`account`) it holds the account rows alone, because the apps and the Activity button are in the rail.
 *
 * Rows come from `shellRows` (the rules, pinned by spec): General settings, Account, My access
 * (an admin, when the hub offers the Admin app), Switch server, Open at launch and Sign out
 * (Refresh is the web strip's). The user and the server head the sheet.
 */
import React, { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import { ActivitySection } from '../activity/ActivitySection.js'
import { useServer } from '../app/ServerProvider.js'
import { Badge } from '../components/ui/Badge.js'
import { MenuRow } from '../components/ui/MenuRow.js'
import { PickerSheet, PickerSheetButton } from '../components/ui/PickerSheet.js'
import { serverDisplayName } from '../connection/hub-origin.js'
import { serverLabelOf } from '../connection/server-name.js'
import { useRouteBadge } from './use-route-badge.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useMe } from '../data/use-me.js'
import { hapticTap } from '../lib/haptics.js'
import { KeyRound, LogOut, Play, Server, Settings, User, X } from '../lib/icons.js'
import { UserAvatar } from '../navigation/UserAvatar.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { useAppStore, type ShellSheetKind } from './app-store.js'
import { frameController } from './frame-controller.js'
import { LaunchPreferenceSheet } from './LaunchPreferenceSheet.js'
import { launchValueLabel } from './launch-choices.js'
import { MY_ACCESS_PATH, adminAppOf, sheetHasActivity, sheetHasApps, shellRows, type ShellRowId } from './shell-model.js'
import { ShellAppBand } from './ShellAppBand.js'
import { ServerSwitchSheet } from './ServerSwitchSheet.js'
import { useShellActions, useShellApps } from './use-shell.js'

export interface ShellSheetProps {
  readonly kind: ShellSheetKind
}

export function ShellSheet({ kind }: ShellSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { server, signOut } = useServer()
  const { data: me } = useMe()
  const { catalog } = useAppCatalog()
  const shell = useShellApps()
  const local = useRouteBadge()
  const { goApp, goGeneralSettings, goAccount } = useShellActions()
  const launchPreference = useAppStore((s) => s.launchPreference)
  const activeAppId = useAppStore((s) => s.active.appId)
  const openApp = useAppStore((s) => s.open)
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)
  const [switching, setSwitching] = useState(false)
  const [launching, setLaunching] = useState(false)

  const translate = useMemo(() => (label: AppLabel): string => t(label.key, { defaultValue: label.fallback }), [t])
  const admin = adminAppOf(catalog)
  const rows = shellRows({ isAdmin: me?.isAdmin === true, hasAdminApp: admin !== null })
  const serverName =
    server === null ? '' : server.name !== undefined ? serverLabelOf(server) : server.label !== '' ? server.label : serverDisplayName(server.serverUrl)
  const launchValue = launchValueLabel(launchPreference, catalog, translate) ?? t('v2.apps.launchLast')

  const press = (row: ShellRowId): void => {
    hapticTap()
    switch (row) {
      case 'general-settings':
        goGeneralSettings()
        break
      case 'account':
        goAccount()
        break
      case 'my-access':
        closeShellSheet()
        if (admin === null) break
        // Admin already framed: it sends no `ready`, so the entry path would never be spent. Navigate it.
        if (activeAppId === admin.app.id && frameController.navigate(MY_ACCESS_PATH)) break
        openApp({ appId: admin.app.id }, MY_ACCESS_PATH)
        break
      case 'switch-server':
        setSwitching(true)
        break
      case 'open-at-launch':
        setLaunching(true)
        break
      case 'sign-out':
        closeShellSheet()
        void signOut()
        break
    }
  }

  const row = (id: ShellRowId): React.JSX.Element => {
    switch (id) {
      case 'general-settings':
        return <MenuRow key={id} testID="shell-row-general-settings" icon={Settings} label={t('v2.apps.generalSettings')} onPress={() => press(id)} />
      case 'account':
        return <MenuRow key={id} testID="shell-row-account" icon={User} label={t('v2.apps.account')} onPress={() => press(id)} />
      case 'my-access':
        return <MenuRow key={id} testID="shell-row-my-access" icon={KeyRound} label={t('v2.apps.myAccess')} onPress={() => press(id)} />
      case 'switch-server':
        return <MenuRow key={id} testID="shell-row-switch-server" icon={Server} label={t('v2.userMenu.servers')} onPress={() => press(id)} />
      case 'open-at-launch':
        return (
          <MenuRow
            key={id}
            testID="shell-row-open-at-launch"
            icon={Play}
            label={t('v2.apps.openAtLaunch')}
            onPress={() => press(id)}
            trailing={<Text style={[styles.value, { color: colors.foregroundMuted }]}>{launchValue}</Text>}
          />
        )
      case 'sign-out':
        return <MenuRow key={id} testID="shell-row-sign-out" icon={LogOut} label={t('v2.userMenu.signOut')} destructive onPress={() => press(id)} />
    }
  }

  // One modal at a time: a second RN Modal presented over a visible one is silently not shown on
  // iOS, so the menu sheet steps out while a sub-sheet is up and returns when it closes.
  if (switching) return <ServerSwitchSheet onClose={() => setSwitching(false)} />
  if (launching) return <LaunchPreferenceSheet onClose={() => setLaunching(false)} />

  return (
    <>
      <PickerSheet
        title={t(kind === 'full' ? 'v2.apps.shellTitle' : 'v2.apps.account')}
        onClose={closeShellSheet}
        testID="shell-sheet"
        headerRight={
          <PickerSheetButton label={t('v2.common.close')} onPress={closeShellSheet}>
            <X size={18} color={colors.foreground} />
          </PickerSheetButton>
        }
      >
        <View style={styles.who} testID="shell-sheet-who">
          <UserAvatar name={me?.username ?? null} />
          <View style={styles.whoText}>
            <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
              {me == null ? t('v2.settings.accountUnknown') : `${me.username} · ${me.isAdmin ? t('v2.settings.roleAdmin') : t('v2.settings.roleViewer')}`}
            </Text>
            {serverName !== '' || local !== null ? (
              <View style={styles.serverLine}>
                {serverName !== '' ? (
                  <Text style={[styles.sub, styles.serverName, { color: colors.foregroundMuted }]} numberOfLines={1}>
                    {serverName}
                  </Text>
                ) : null}
                {local === null ? null : (
                  <Badge size="sm" tone={local ? 'success' : 'warning'} label={t(local ? 'v2.apps.routeLocal' : 'v2.apps.routeRemote')} />
                )}
              </View>
            ) : null}
          </View>
        </View>
        {sheetHasActivity(kind) ? <ActivitySection /> : null}
        {sheetHasApps(kind) && shell.selectorState === 'ready' && shell.apps.length > 1 ? (
          <View testID="shell-sheet-apps" style={[styles.appsBlock, { borderBottomColor: colors.borderSubtle }]}>
            <Text style={[styles.section, { color: colors.foregroundSubtle }]}>{t('v2.apps.apps')}</Text>
            <ShellAppBand apps={shell.apps} onSelect={goApp} />
          </View>
        ) : null}
        <View testID="shell-sheet-rows">{rows.map(row)}</View>
      </PickerSheet>
    </>
  )
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
  whoText: { flex: 1, gap: SPACING.xs },
  name: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  serverLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  serverName: { flexShrink: 1 },
  sub: { fontSize: TYPOGRAPHY.size.sm },
  section: { fontSize: TYPOGRAPHY.size.xs, fontWeight: TYPOGRAPHY.weight.medium, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.sm },
  appsBlock: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: SPACING.sm, paddingBottom: SPACING.sm },
  value: { fontSize: TYPOGRAPHY.size.md },
})
