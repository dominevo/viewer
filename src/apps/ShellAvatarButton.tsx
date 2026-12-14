/**
 * ShellAvatarButton — the user's avatar at the rail's foot. It opens the account menu (the merged user and server row);
 * the Activity centre's state is the Activity button above it, so the avatar carries only the route dot and, where
 * this phone receives push at the hub, the notifications bell (`useShellStatus`). The phone's bar leads with the open
 * app's tile instead (`ShellAppTile`, planning#1201); it wears the same two marks.
 */
import React, { memo, useEffect } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'

import { useMe } from '../data/use-me.js'
import { hapticTap } from '../lib/haptics.js'
import { Bell } from '../lib/icons.js'
import { AVATAR_SIZE, UserAvatar } from '../navigation/UserAvatar.js'
import { useTheme } from '../theme/theme-provider.js'
import { useAppStore } from './app-store.js'
import type { RailCaption } from './rail-caption.js'
import type { ShellTone } from './shell-status.js'
import { useShellStatus } from './use-shell-status.js'

export const SHELL_AVATAR_TEST_ID = 'shell-avatar-button'
export const SHELL_AVATAR_ROUTE_DOT_TEST_ID = 'shell-avatar-route-dot'
export const SHELL_NOTIFICATIONS_MARK_TEST_ID = 'shell-notifications-mark'
const ROUTE_DOT = 10
const BELL_MARK = 14
const BELL_GLYPH = 9
const PULSE_MS = 700

/** i18n key of what each tone says to a screen reader. */
const TONE_LABEL_KEYS: Readonly<Record<ShellTone, string>> = {
  neutral: 'v2.apps.statusOffline',
  pulsing: 'v2.apps.statusConnecting',
  success: 'v2.apps.routeLocal',
  warning: 'v2.apps.routeRemote',
  hollow: 'v2.apps.statusRouteUnknown',
}

/**
 * The route dot at the avatar / tile corner: success = on the local network, warning = remote, a pulsing neutral
 * while connecting, a plain neutral when offline and a hollow ring when connected over a route nobody could name.
 */
export function RouteDot(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const reduced = useReducedMotion()
  const { tone } = useShellStatus()
  const beat = useSharedValue(1)
  useEffect(() => {
    cancelAnimation(beat)
    beat.set(1)
    if (tone === 'pulsing' && !reduced) beat.set(withRepeat(withTiming(0.35, { duration: PULSE_MS, easing: Easing.inOut(Easing.ease) }), -1, true))
  }, [tone, reduced, beat])
  const pulse = useAnimatedStyle(() => ({ opacity: beat.get() }))
  const fill =
    tone === 'success' ? colors.success : tone === 'warning' ? colors.warning : tone === 'hollow' ? 'transparent' : tone === 'pulsing' ? colors.foregroundSubtle : colors.foregroundDisabled
  return (
    <Animated.View
      testID={SHELL_AVATAR_ROUTE_DOT_TEST_ID}
      pointerEvents="none"
      accessible
      accessibilityLabel={t(TONE_LABEL_KEYS[tone])}
      style={[
        styles.routeDot,
        { backgroundColor: fill, borderColor: tone === 'hollow' ? colors.foregroundSubtle : colors.backgroundElevated },
        pulse,
      ]}
    />
  )
}

/** A small bell at the top-left corner while this phone receives push at the hub; nothing otherwise. */
export function NotificationsMark(): React.JSX.Element | null {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { notificationsOn } = useShellStatus()
  if (!notificationsOn) return null
  return (
    <View
      testID={SHELL_NOTIFICATIONS_MARK_TEST_ID}
      pointerEvents="none"
      accessible
      accessibilityLabel={t('v2.apps.statusNotificationsOn')}
      style={[styles.bellMark, { backgroundColor: colors.primary, borderColor: colors.backgroundElevated }]}
    >
      <Bell size={BELL_GLYPH} color={colors.primaryForeground} />
    </View>
  )
}

export const ShellAvatarButton = memo(function ShellAvatarButton({ caption }: { readonly caption?: RailCaption }): React.JSX.Element {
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
      style={caption === undefined ? styles.hit : caption.rowStyle}
    >
      <View style={styles.hit}>
        <UserAvatar name={me?.username ?? null} />
        <RouteDot />
        <NotificationsMark />
      </View>
      {caption === undefined ? null : (
        <Text numberOfLines={1} style={caption.textStyle}>
          {caption.text}
        </Text>
      )}
    </Pressable>
  )
})

const styles = StyleSheet.create({
  bellMark: { position: 'absolute', top: -2, left: -2, width: BELL_MARK, height: BELL_MARK, borderRadius: BELL_MARK / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  routeDot: { position: 'absolute', bottom: 0, right: 0, width: ROUTE_DOT, height: ROUTE_DOT, borderRadius: ROUTE_DOT / 2, borderWidth: 1.5 },
  hit: { width: AVATAR_SIZE, height: AVATAR_SIZE, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
})
