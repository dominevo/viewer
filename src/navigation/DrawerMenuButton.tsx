/**
 * DrawerMenuButton — the user's avatar at the LEFT of the home bar (phone and wide
 * window). It opens the one app drawer (`src/apps/AppDrawer.tsx`), whose footer row
 * shows the user and the server and opens the account sheet.
 */
import React, { memo } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useTranslation } from 'react-i18next'

import { useAppStore } from '../apps/app-store.js'
import { hapticTap } from '../lib/haptics.js'
import { useMe } from '../data/use-me.js'
import { AVATAR_SIZE, UserAvatar } from './UserAvatar.js'

export const DRAWER_MENU_TEST_ID = 'drawer-menu-button'

const HIT = AVATAR_SIZE

export const DrawerMenuButton = memo(function DrawerMenuButton(): React.JSX.Element {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const open = useAppStore((s) => s.drawerOpen)
  const setDrawerOpen = useAppStore((s) => s.setDrawerOpen)
  return (
    <Pressable
      testID={DRAWER_MENU_TEST_ID}
      onPress={() => {
        hapticTap()
        setDrawerOpen(true)
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={t('v2.apps.openMenu')}
      style={styles.hit}
    >
      <UserAvatar name={me?.username ?? null} />
    </Pressable>
  )
})

const styles = StyleSheet.create({
  hit: { width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
})
