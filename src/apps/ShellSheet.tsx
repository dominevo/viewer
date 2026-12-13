/**
 * ShellSheet — the ONE sheet the shell opens from the bar's app tile. On a phone (`full`) it is the app
 * switcher: the apps the hub offered (a horizontal band of tiles, `ShellAppBand`), the Activity centre (only while
 * it has something to show: `ActivitySection`), then the rows Server, Account and General settings
 * (planning#1201). Beside the rail (`account`) it holds the signed-in user, the server and General settings alone,
 * because the apps and the Activity button are in the rail.
 *
 * Rows come from `shellRows` (the rules, pinned by spec). They only lead to Settings, where the account, the servers
 * (switch, add, sign out, remove) and "Open at launch" live (planning#1118).
 */
import React, { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { AppLabel } from '@dominevo/types'

import { ActivitySection } from '../activity/ActivitySection.js'
import { useServer } from '../app/ServerProvider.js'
import { Badge } from '../components/ui/Badge.js'
import { MENU_ROW_ICON_SIZE, MenuRow } from '../components/ui/MenuRow.js'
import { PickerSheet, PickerSheetButton } from '../components/ui/PickerSheet.js'
import { serverDisplayName } from '../connection/hub-origin.js'
import { serverLabelOf } from '../connection/server-name.js'
import { useRouteBadge } from './use-route-badge.js'
import { useAppCatalog } from '../data/use-apps.js'
import { useMe } from '../data/use-me.js'
import { hapticTap } from '../lib/haptics.js'
import { ChevronRight, Server, Settings, X } from '../lib/icons.js'
import { UserAvatar } from '../navigation/UserAvatar.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING, TYPOGRAPHY } from '../theme/tokens.js'
import { useAppStore, type ShellSheetKind } from './app-store.js'
import { sheetHasActivity, sheetHasApps, shellRows, type ShellRowId } from './shell-model.js'
import { ShellAppBand } from './ShellAppBand.js'
import { useShellActions, useShellApps } from './use-shell.js'

export interface ShellSheetProps {
  readonly kind: ShellSheetKind
}

export function ShellSheet({ kind }: ShellSheetProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { server } = useServer()
  const { data: me } = useMe()
  const { catalog } = useAppCatalog()
  const shell = useShellApps()
  const local = useRouteBadge()
  const { goApp, goGeneralSettings, goAccount, goServer } = useShellActions()
  const closeShellSheet = useAppStore((s) => s.closeShellSheet)

  const translate = useMemo(() => (label: AppLabel): string => t(label.key, { defaultValue: label.fallback }), [t])
  const rows = shellRows(kind)
  const serverName =
    server === null ? '' : server.name !== undefined ? serverLabelOf(server) : server.label !== '' ? server.label : serverDisplayName(server.serverUrl)

  const accountLabel =
    me == null ? t('v2.settings.accountUnknown') : `${me.username} · ${me.isAdmin ? t('v2.settings.roleAdmin') : t('v2.settings.roleViewer')}`
  const routeBadge =
    local === null ? null : <Badge size="sm" tone={local ? 'success' : 'warning'} label={t(local ? 'v2.apps.routeLocal' : 'v2.apps.routeRemote')} />
  const chevron = <ChevronRight size={MENU_ROW_ICON_SIZE} color={colors.foregroundSubtle} />

  const press = (id: ShellRowId): void => {
    hapticTap()
    if (id === 'general-settings') goGeneralSettings()
    else if (id === 'server') {
      if (server !== null) goServer(server.id)
    } else goAccount()
  }

  const row = (id: ShellRowId): React.JSX.Element | null => {
    const onPress = (): void => press(id)
    switch (id) {
      case 'server':
        // No saved server, no row: there is nothing to name or switch.
        if (serverName === '') return null
        return (
          <MenuRow
            key={id}
            testID="shell-row-server"
            icon={Server}
            label={serverName}
            onPress={onPress}
            trailing={
              <View style={styles.trailing}>
                {routeBadge}
                {chevron}
              </View>
            }
          />
        )
      case 'account':
        return (
          <MenuRow
            key={id}
            testID="shell-row-account"
            leading={<UserAvatar name={me?.username ?? null} size={MENU_ROW_ICON_SIZE} />}
            label={accountLabel}
            onPress={onPress}
            trailing={chevron}
          />
        )
      case 'general-settings':
        return <MenuRow key={id} testID="shell-row-general-settings" icon={Settings} label={t('v2.apps.generalSettings')} onPress={onPress} />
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
        {kind === 'full' ? null : (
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
        )}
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
  who: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md },
  whoText: { flex: 1, gap: SPACING.xs },
  name: { fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.bold },
  serverLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  serverName: { flexShrink: 1 },
  sub: { fontSize: TYPOGRAPHY.size.sm },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  appsBlock: { borderBottomWidth: StyleSheet.hairlineWidth, marginBottom: SPACING.sm, paddingBottom: SPACING.sm },
})
