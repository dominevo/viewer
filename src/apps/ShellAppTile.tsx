/**
 * ShellAppTile — the phone bar's leading button (planning#1201): the icon of the app on screen in the
 * tile shape the rail's buttons wear. It opens the ONE shell sheet (the apps, then the merged user and
 * server row and General settings). On the Viewer's own screens it wears the Dominevo mark, on any other app that
 * app's icon (`shellTileFace`). It carries the Activity centre's state — the running count and the
 * "ready" dot, no progress ring: a square has no ring form — then the route dot (bottom right: LAN, remote, connecting,
 * offline) and, where push is registered at the hub, the notifications bell (top left).
 */
import React, { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useTranslation } from 'react-i18next'

import { ActivityHaloOverlay } from '../activity/ActivityHalo.js'
import { useActivitySignals } from '../activity/use-activity-signals.js'
import { hapticTap } from '../lib/haptics.js'
import { AVATAR_SIZE } from '../navigation/UserAvatar.js'
import { BrandMark } from '../theme/brand-logo.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS } from '../theme/tokens.js'
import { AppIconView } from './AppIconView.js'
import { useAppStore } from './app-store.js'
import { NotificationsMark, RouteDot } from './ShellAvatarButton.js'
import { shellTileFace, type TileFace } from './shell-model.js'
import { useShellApps } from './use-shell.js'

export const SHELL_APP_TILE_TEST_ID = 'shell-app-tile'
export const SHELL_APP_TILE_MARK_TEST_ID = 'shell-app-tile-mark'
export const SHELL_APP_TILE_APP_TEST_ID = 'shell-app-tile-app'

/** The tile is the bar's 34 pt control; a glyph sits at 20, an image at 24, the mark at 24. */
export const TILE_SIZE = AVATAR_SIZE
const GLYPH_SIZE = 20
const IMAGE_SIZE = 24

function Face({ face }: { readonly face: TileFace }): React.JSX.Element {
  const { colors } = useTheme()
  if (face.kind === 'mark') {
    return (
      <View testID={SHELL_APP_TILE_MARK_TEST_ID}>
        <BrandMark size={IMAGE_SIZE} />
      </View>
    )
  }
  const { app } = face
  return (
    <View testID={SHELL_APP_TILE_APP_TEST_ID}>
      <AppIconView
        icon={app.icon}
        addonId={app.addonId}
        size={app.icon.kind === 'image' ? IMAGE_SIZE : GLYPH_SIZE}
        color={colors.primary}
      />
    </View>
  )
}

export const ShellAppTile = memo(function ShellAppTile(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const shell = useShellApps()
  const signals = useActivitySignals(false)
  const open = useAppStore((s) => s.shellSheet !== null)
  const openShellSheet = useAppStore((s) => s.openShellSheet)
  return (
    <Pressable
      testID={SHELL_APP_TILE_TEST_ID}
      onPress={() => {
        hapticTap()
        openShellSheet('full')
      }}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={t('v2.apps.openMenu')}
      style={styles.hit}
    >
      <View style={[styles.tile, { backgroundColor: colors.surfaceHover, borderColor: colors.border }]}>
        <Face face={shellTileFace(shell)} />
      </View>
      <ActivityHaloOverlay size={TILE_SIZE} signals={signals} ring={false} />
      <RouteDot />
      <NotificationsMark />
    </Pressable>
  )
})

const styles = StyleSheet.create({
  hit: { width: TILE_SIZE, height: TILE_SIZE, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  tile: {
    width: TILE_SIZE,
    height: TILE_SIZE,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
