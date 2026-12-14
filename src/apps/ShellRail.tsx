/**
 * ShellRail — the ONE thin rail (48 px) of a tablet and a desktop window. Apps at the top (the
 * hub's list, the active one lit), General settings, the Activity button (while the centre has
 * something to show) and the avatar at the foot, in every app. No search, no
 * viewer navigation: the Viewer's own tabs are its bottom bar. The app selector is not drawn
 * while a list that answered offers a single app.
 */
import React, { useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ActivityButton } from '../activity/ActivityButton.js'
import { hapticTap } from '../lib/haptics.js'
import { Layers, Settings } from '../lib/icons.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, type ColorTokens } from '../theme/tokens.js'
import { AppIconView } from './AppIconView.js'
import { useAppStore } from './app-store.js'
import { AppIncompatMark } from './AppIncompatMark.js'
import { SHELL_RAIL_WIDTH } from './shell-rail-metrics.js'
import { GENERAL_SETTINGS_PATH, showsAppSelector } from './shell-model.js'
import { ShellAvatarButton } from './ShellAvatarButton.js'
import { useShellActions, useShellApps } from './use-shell.js'

const BUTTON_SIZE = 36

export function ShellRail(): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const shell = useShellApps()
  const { goApp, goGeneralSettings } = useShellActions()
  const hostedOnScreen = useAppStore((s) => s.active.appId === null)
  const onGeneral = hostedOnScreen && pathname.startsWith(GENERAL_SETTINGS_PATH)

  return (
    <View
      testID="shell-rail"
      style={[
        styles.rail,
        {
          width: SHELL_RAIL_WIDTH + insets.left,
          paddingLeft: insets.left,
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
        },
      ]}
    >
      <ScrollView contentContainerStyle={styles.column} showsVerticalScrollIndicator={false} style={styles.apps}>
        {!showsAppSelector(shell) ? null : shell.selectorState !== 'ready' ? (
          <View
            style={styles.button}
            testID="shell-rail-pending"
            accessibilityRole="progressbar"
            accessibilityLabel={t(shell.selectorState === 'pending' ? 'v2.apps.loading' : 'v2.apps.unavailable')}
          >
            <Layers size={18} color={colors.foregroundDisabled} />
          </View>
        ) : (
          <View style={styles.column} accessibilityRole="tablist">
            {shell.apps.map((app) => {
              const lit = app.selected && !onGeneral
              return (
                <Pressable
                  key={app.id}
                  testID={`shell-app-${app.id}`}
                  onPress={() => goApp(app.id)}
                  accessibilityRole="tab"
                  accessibilityLabel={app.needsAppUpdate ? `${app.label}, ${t('v2.versions.needsUpdate')}` : app.label}
                  accessibilityState={{ selected: lit }}
                  style={[styles.button, lit ? styles.selected : null]}
                >
                  <AppIconView icon={app.icon} addonId={app.addonId} size={18} color={lit ? colors.primary : colors.foregroundMuted} />
                  {app.needsAppUpdate ? <AppIncompatMark size={10} /> : null}
                </Pressable>
              )
            })}
          </View>
        )}
      </ScrollView>
      <View style={styles.foot}>
        <Pressable
          testID="shell-general-settings"
          onPress={() => {
            hapticTap()
            goGeneralSettings()
          }}
          accessibilityRole="button"
          accessibilityLabel={t('v2.apps.generalSettings')}
          accessibilityState={{ selected: onGeneral }}
          style={[styles.button, onGeneral ? styles.selected : null]}
        >
          <Settings size={18} color={onGeneral ? colors.primary : colors.foregroundMuted} />
        </Pressable>
        <ActivityButton menuAlign="start" />
        <ShellAvatarButton />
      </View>
    </View>
  )
}

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    rail: {
      backgroundColor: colors.backgroundElevated,
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: colors.border,
    },
    apps: { flex: 1 },
    column: { alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.md },
    foot: { alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.md },
    button: {
      width: BUTTON_SIZE,
      height: BUTTON_SIZE,
      borderRadius: RADIUS.md,
      // A transparent border on every button so the lit one's ring shifts nothing.
      borderWidth: 1,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    selected: { backgroundColor: colors.surfaceHover, borderColor: colors.primary },
  })
