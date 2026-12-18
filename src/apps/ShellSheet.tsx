/**
 * ShellSheet — the ONE sheet the shell opens from the bar's app tile. On a phone (`full`) it is the app
 * switcher: the apps the hub offered (a horizontal band of tiles, `ShellAppBand`), the Activity centre (only while
 * it has something to show: `ActivitySection`), then ONE row for the user and the server (avatar, "user · role", the server's
 * name, the route) and General settings (planning#1223). Beside the rail (`account`) it holds that merged row alone: the
 * apps, the Activity button and General settings are in the rail. A status line tops both ("Connected · LAN · Notifications
 * on", `shellStatus`).
 *
 * Rows come from `shellRows` (the rules, pinned by spec). They only lead to Settings, where the account, the servers
 * (switch, add, sign out, remove) and "Open at launch" live (planning#1118); the merged row opens the server's page.
 */
import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ActivitySection } from '../activity/ActivitySection.js'
import { useServer } from '../app/ServerProvider.js'
import { Badge } from '../components/ui/Badge.js'
import { MENU_ROW_ICON_SIZE, MenuRow } from '../components/ui/MenuRow.js'
import { PickerSheet, PickerSheetButton } from '../components/ui/PickerSheet.js'
import { serverDisplayName } from '../connection/hub-origin.js'
import { serverLabelOf } from '../connection/server-name.js'
import { useMe } from '../data/use-me.js'
import { hapticTap } from '../lib/haptics.js'
import { ChevronRight, Settings, X } from '../lib/icons.js'
import { AVATAR_SIZE, UserAvatar } from '../navigation/UserAvatar.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { useAppStore, type ShellSheetKind } from './app-store.js'
import { sheetHasActivity, sheetHasApps, shellRows, type ShellRowId } from './shell-model.js'
import { ShellAppBand } from './ShellAppBand.js'
import { useShellStatus } from './use-shell-status.js'
import { useShellActions, useShellApps } from './use-shell.js'

export interface ShellSheetProps {
  readonly kind: ShellSheetKind
}

export function ShellSheet({ kind }: ShellSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { server } = useServer()
  const { data: me } = useMe()
  const shell = useShellApps()
  const status = useShellStatus()
  const { goApp, goGeneralSettings, goServer } = useShellActions()
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)

  // No saved server, nowhere for the merged row to go: it is not shown.
  const rows = shellRows(kind).filter((id) => id !== 'me' || server !== null)
  const serverName =
    server === null ? '' : server.name !== undefined ? serverLabelOf(server) : server.label !== '' ? server.label : serverDisplayName(server.serverUrl)

  const accountLabel =
    me == null ? t('v2.settings.accountUnknown') : `${me.username} · ${me.isAdmin ? t('v2.settings.roleAdmin') : t('v2.settings.roleViewer')}`
  const routeBadge =
    status.tone === 'success' || status.tone === 'warning' ? (
      <Badge size="sm" uppercase tone={status.tone} label={t(status.tone === 'success' ? 'v2.apps.routeLocal' : 'v2.apps.routeRemote')} />
    ) : null
  const statusLine = status.statusLine.map((key) => t(key)).join(' · ')

  const press = (id: ShellRowId): void => {
    hapticTap()
    if (id === 'general-settings') goGeneralSettings()
    else if (server !== null) goServer(server.id)
  }

  const row = (id: ShellRowId): React.JSX.Element => {
    const onPress = (): void => press(id)
    switch (id) {
      case 'me':
        return (
          <MenuRow
            key={id}
            testID="shell-row-me"
            leading={<UserAvatar name={me?.username ?? null} />}
            label={accountLabel}
            description={serverName}
            onPress={onPress}
            trailing={
              <View style={styles.trailing}>
                {routeBadge}
                <ChevronRight size={MENU_ROW_ICON_SIZE} color={colors.foregroundSubtle} />
              </View>
            }
          />
        )
      case 'general-settings':
        // The icon sits centred in the avatar's footprint, so both rows' text starts in one column.
        return (
          <MenuRow
            key={id}
            testID="shell-row-general-settings"
            leading={
              <View testID="general-settings-leading" style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, alignItems: 'center', justifyContent: 'center' }}>
                <Settings size={MENU_ROW_ICON_SIZE} color={colors.foregroundMuted} />
              </View>
            }
            label={t('v2.apps.generalSettings')}
            onPress={onPress}
          />
        )
    }
  }

  return (
    <>
      <PickerSheet
        title={t(kind === 'full' ? 'v2.apps.apps' : 'v2.apps.account')}
        onClose={closeShellSheet}
        testID="shell-sheet"
        headerRight={
          <PickerSheetButton label={t('v2.common.close')} onPress={closeShellSheet}>
            <X size={18} color={colors.foreground} />
          </PickerSheetButton>
        }
      >
        <View style={styles.status}>
          <Text testID="shell-sheet-status" style={[styles.statusText, { color: colors.foregroundMuted }]} numberOfLines={1}>
            {statusLine}
          </Text>
        </View>
        {sheetHasApps(kind) && shell.selectorState === 'ready' && shell.apps.length > 1 ? (
          <View testID="shell-sheet-apps" style={[styles.appsBlock, { borderBottomColor: colors.borderSubtle }]}>
            <ShellAppBand apps={shell.apps} onSelect={goApp} />
          </View>
        ) : null}
        {sheetHasActivity(kind) ? <ActivitySection /> : null}
        <View testID="shell-sheet-rows">{rows.map(row)}</View>
      </PickerSheet>
    </>
  )
}

const styles = StyleSheet.create({
  status: { flexShrink: 0, paddingHorizontal: SPACING.xl, paddingBottom: SPACING.sm },
  statusText: { fontSize: TYPOGRAPHY.size.sm },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  appsBlock: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: SPACING.sm, paddingBottom: SPACING.sm },
})
