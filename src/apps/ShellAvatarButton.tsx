/**
 * ShellAvatarButton — the user's avatar at the rail's foot. It opens the account menu (General settings); the Activity
 * centre's state is the Activity button above it, so the avatar carries only the route dot (local / remote). The phone's
 * bar leads with the open app's tile instead (`ShellAppTile`, planning#1201).
 */
import React, { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useMe } from '../data/use-me.js'
import { hapticTap } from '../lib/haptics.js'
import { AVATAR_SIZE, UserAvatar } from '../navigation/UserAvatar.js'
import { useTheme } from '../theme/theme-provider.js'
import { useAppStore } from './app-store.js'
import { useRouteBadge } from './use-route-badge.js'

export const SHELL_AVATAR_TEST_ID = 'shell-avatar-button'
export const SHELL_AVATAR_ROUTE_DOT_TEST_ID = 'shell-avatar-route-dot'
const ROUTE_DOT = 10

/** The rail avatar's route dot: success = local, warning = remote, nothing without a live hub address. */
export function RouteDot(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const local = useRouteBadge()
  if (local === null) return null
  const label = t(local ? 'v2.apps.routeLocal' : 'v2.apps.routeRemote')
  return (
    <View
      testID={SHELL_AVATAR_ROUTE_DOT_TEST_ID}
      pointerEvents="none"
      accessible
      accessibilityLabel={label}
      style={[styles.routeDot, { backgroundColor: local ? colors.success : colors.warning, borderColor: colors.backgroundElevated }]}
    />
  )
}

export const ShellAvatarButton = memo(function ShellAvatarButton(): React.JSX.Element {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const open = useAppStore((s) => s.shellSheet !== null)
  const openShellSheet = useAppStore((s) => s.openShellSheet)
  return (
    <Pressable
      testID={SHELL_AVATAR_TEST_ID}
      onPress={() => {
        hapticTap()
        openShellSheet('account')
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={t('v2.apps.openMenu')}
      style={styles.hit}
    >
      <UserAvatar name={me?.username ?? null} />
      <RouteDot />
    </Pressable>
  )
})

const styles = StyleSheet.create({
  routeDot: { position: 'absolute', bottom: 0, right: 0, width: ROUTE_DOT, height: ROUTE_DOT, borderRadius: ROUTE_DOT / 2, borderWidth: 1.5 },
  hit: { width: AVATAR_SIZE, height: AVATAR_SIZE, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
})
