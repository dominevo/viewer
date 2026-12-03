/**
 * HomeBar — the top bar of the list pages (Cameras, Library, Grids,
 * Notifications, Settings root). Agreed with the operator 2026-11-24 (#691),
 * reshaped with the shell redesign (planning#866).
 *
 *   - `phone` (48 px, no shell rail): the user's avatar (opens the one shell sheet, and wears the
 *     Activity centre's state) at the left, the tab's title centred, the bell at the right. The
 *     bottom bar stays.
 *   - `wide` (56 px, h-14 like the admin), beside the shell rail, which carries the avatar and the
 *     Activity button: the section title at the left, then the bell. No search: search is the Admin's.
 *
 * It spends the top safe-area inset once; the screens below read
 * `useScreenTopInset()` and spend none (`TopInsetSpentContext`).
 */
import React, { memo, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useShellRailShown } from '../apps/use-shell.js'
import { ShellAvatarButton } from '../apps/ShellAvatarButton.js'
import { hapticTap } from '../lib/haptics.js'
import { Bell } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, type ColorTokens } from '../theme/tokens.js'
import { homeBarHeight, type HomeBarVariant } from './bar-kind.js'
import { isItemActive, isNotificationsActive, routeItems } from './nav-items.js'

export const HOME_BAR_TEST_ID = 'home-bar'
export const HOME_BAR_BELL_TEST_ID = 'home-bar-bell'

const HIT = 40
const BELL_ICON_SIZE = 22

export interface HomeBarProps {
  readonly variant: HomeBarVariant
  /** Current route path, for the wide bar's section title and the bell's no-op. */
  readonly pathname: string
  /**
   * Wraps the bell. Inside `<Tabs>` the navigator supplies a `TabTrigger` (that
   * preserves per-tab state and does the navigating); without it the bell does
   * nothing — it is only mounted inside the tab tree.
   */
  readonly wrapBell: (children: React.ReactElement) => React.JSX.Element
}

export const HomeBar = memo(function HomeBar({ variant, pathname, wrapBell }: HomeBarProps): React.JSX.Element {
  const { colors } = useTheme()
  const { t } = useTranslation()
  const insets = useSafeAreaInsets()
  const railShown = useShellRailShown()
  const styles = useMemo(() => createStyles(colors), [colors])
  const wide = variant === 'wide'
  // `/` is the app's index and lands on the Cameras tab; it has no segment of its own.
  const section = routeItems.find((tab) => isItemActive(pathname === '/' ? '/cameras' : pathname, tab.segment))

  const bellActive = isNotificationsActive(pathname)
  const title = section === undefined ? '' : t(`nav.${section.key}`)

  const bell = wrapBell(
    <Pressable
      testID={HOME_BAR_BELL_TEST_ID}
      onPress={() => hapticTap()}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={t('nav.notifications')}
      accessibilityState={{ selected: bellActive }}
      // Flattened: an `asChild` slot spreads the child's style, and an array becomes `{0:…,1:…}` (#919).
      style={StyleSheet.flatten([styles.hit, bellActive && styles.hitActive])}
    >
      <Bell size={BELL_ICON_SIZE} color={bellActive ? colors.primary : colors.foregroundMuted} />
    </Pressable>,
  )

  return (
    <View
      testID={HOME_BAR_TEST_ID}
      style={[
        styles.bar,
        {
          height: homeBarHeight(variant) + insets.top,
          paddingTop: insets.top,
          // A notch in landscape sits at the side: keep the bar's content clear of it.
          paddingLeft: SPACING.lg + (railShown ? 0 : insets.left),
          paddingRight: SPACING.lg + insets.right,
        },
      ]}
    >
      {wide ? (
        <>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          <View style={styles.spacer} />
          {bell}
        </>
      ) : (
        <>
          <ShellAvatarButton kind="full" />
          <View style={[styles.centre, { top: insets.top }]} pointerEvents="none">
            <Text style={styles.centreTitle} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
          </View>
          <View style={styles.spacer} />
          {bell}
        </>
      )}
    </View>
  )
})

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.md,
      backgroundColor: colors.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    hit: { width: HIT, height: HIT, alignItems: 'center', justifyContent: 'center' },
    hitActive: { backgroundColor: colors.surface, borderRadius: RADIUS.lg },
    spacer: { flex: 1 },
    // The tab's title, centred on the BAR, not on the room left between the buttons.
    centre: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
    centreTitle: { maxWidth: '50%', color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold },
    title: { color: colors.foreground, fontSize: TYPOGRAPHY.size.lg, fontWeight: TYPOGRAPHY.weight.bold, marginRight: SPACING.lg },
  })
