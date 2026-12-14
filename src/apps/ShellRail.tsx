/**
 * ShellRail — the shell rail of a tablet and a desktop window. Collapsed (72 px) every entry is an
 * icon with a small label under it, drawn with the floating bottom bar's glyph and label sizes and
 * its lit state; expanded (260 px, a toggle at the top, remembered per device) it is icon + name in
 * one row and PUSHES the content. Apps at the top (the hub's list, the active one lit), General
 * settings, the Activity button (while the centre has something to show) and the avatar at the
 * foot, in every app. No search, no viewer navigation: the Viewer's own tabs are its bottom bar.
 * The app selector is not drawn while a list that answered offers a single app.
 */
import React, { useEffect, useMemo } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ActivityButton } from '../activity/ActivityButton.js'
import { GlassSurface } from '../components/ui/GlassSurface.js'
import { hapticTap } from '../lib/haptics.js'
import { Layers, PanelLeftClose, PanelLeftOpen, Settings } from '../lib/icons.js'
import { useShellRailStore } from '../store/shell-rail-store.js'
import { useTheme } from '../theme/theme-provider.js'
import { RADIUS, SPACING, TYPOGRAPHY, withAlpha, type ColorTokens } from '../theme/tokens.js'
import { AppIconView } from './AppIconView.js'
import { useAppStore } from './app-store.js'
import { AppIncompatMark } from './AppIncompatMark.js'
import { SHELL_RAIL_ICON_SIZE, SHELL_RAIL_LABEL_SIZE, shellRailWidth } from './shell-rail-metrics.js'
import { GENERAL_SETTINGS_PATH, showsAppSelector } from './shell-model.js'
import { ShellAvatarButton } from './ShellAvatarButton.js'
import { useShellActions, useShellApps } from './use-shell.js'

interface RailEntryProps {
  readonly testID: string
  readonly label: string
  readonly accessibilityLabel: string
  readonly expanded: boolean
  readonly selected: boolean
  readonly role: 'tab' | 'button'
  readonly onPress: () => void
  /** The glyph, drawn at the bottom bar's size in the colour it is handed. */
  readonly icon: (color: string) => React.ReactNode
  /** A mark on the glyph's corner (the incompatible-app warning). */
  readonly mark?: React.ReactNode
}

/** One rail entry: icon over label when collapsed, icon beside name when expanded. */
function RailEntry({ testID, label, accessibilityLabel, expanded, selected, role, onPress, icon, mark }: RailEntryProps): React.JSX.Element {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const color = selected ? colors.primaryFill : colors.foregroundMuted
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      style={[expanded ? styles.entryRow : styles.entryColumn, selected ? styles.lit : null]}
    >
      <View style={styles.glyph}>
        {icon(color)}
        {mark}
      </View>
      <Text numberOfLines={1} style={[expanded ? styles.nameText : styles.labelText, { color }]}>
        {label}
      </Text>
    </Pressable>
  )
}

/** The foot's Activity button and avatar keep their own controls; a label sits beside or under each. */
function FootControl({ expanded, label, children }: { readonly expanded: boolean; readonly label: string; readonly children: React.ReactNode }): React.JSX.Element {
  const { colors } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  return (
    <View style={expanded ? styles.entryRow : styles.entryColumn}>
      {children}
      <Text numberOfLines={1} style={[expanded ? styles.nameText : styles.labelText, { color: colors.foregroundMuted }]}>
        {label}
      </Text>
    </View>
  )
}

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
  const expanded = useShellRailStore((s) => s.expanded)
  const toggle = useShellRailStore((s) => s.toggle)
  const hydrate = useShellRailStore((s) => s.hydrate)
  useEffect(() => {
    void hydrate()
  }, [hydrate])
  const ToggleIcon = expanded ? PanelLeftClose : PanelLeftOpen

  return (
    <GlassSurface
      opaque
      variant="bar"
      radius={0}
      shadow={false}
      testID="shell-rail"
      style={{ width: shellRailWidth(expanded) + insets.left }}
      contentStyle={[styles.rail, { paddingLeft: insets.left, paddingTop: insets.top, paddingBottom: insets.bottom }]}
    >
      <Pressable
        testID="shell-rail-toggle"
        onPress={() => {
          hapticTap()
          toggle()
        }}
        accessibilityRole="button"
        accessibilityLabel={t(expanded ? 'v2.apps.collapseRail' : 'v2.apps.expandRail')}
        accessibilityState={{ expanded }}
        style={[styles.toggle, expanded ? styles.toggleEnd : null]}
      >
        <ToggleIcon size={SHELL_RAIL_ICON_SIZE} color={colors.foregroundMuted} />
      </Pressable>
      <ScrollView contentContainerStyle={styles.column} showsVerticalScrollIndicator={false} style={styles.apps}>
        {!showsAppSelector(shell) ? null : shell.selectorState !== 'ready' ? (
          <View
            style={styles.toggle}
            testID="shell-rail-pending"
            accessibilityRole="progressbar"
            accessibilityLabel={t(shell.selectorState === 'pending' ? 'v2.apps.loading' : 'v2.apps.unavailable')}
          >
            <Layers size={SHELL_RAIL_ICON_SIZE} color={colors.foregroundDisabled} />
          </View>
        ) : (
          <View style={styles.column} accessibilityRole="tablist">
            {shell.apps.map((app) => {
              const lit = app.selected && !onGeneral
              return (
                <RailEntry
                  key={app.id}
                  testID={`shell-app-${app.id}`}
                  label={app.label}
                  accessibilityLabel={app.needsAppUpdate ? `${app.label}, ${t('v2.versions.needsUpdate')}` : app.label}
                  expanded={expanded}
                  selected={lit}
                  role="tab"
                  onPress={() => goApp(app.id)}
                  icon={(color) => <AppIconView icon={app.icon} addonId={app.addonId} size={SHELL_RAIL_ICON_SIZE} color={color} />}
                  mark={app.needsAppUpdate ? <AppIncompatMark size={10} /> : null}
                />
              )
            })}
          </View>
        )}
      </ScrollView>
      <View style={styles.foot}>
        <RailEntry
          testID="shell-general-settings"
          label={t('v2.apps.generalSettingsShort')}
          accessibilityLabel={t('v2.apps.generalSettings')}
          expanded={expanded}
          selected={onGeneral}
          role="button"
          onPress={() => {
            hapticTap()
            goGeneralSettings()
          }}
          icon={(color) => <Settings size={SHELL_RAIL_ICON_SIZE} color={color} />}
        />
        <ActivityButton
          menuAlign="start"
          caption={{
            text: t('v2.activity.title'),
            rowStyle: expanded ? styles.entryRow : styles.entryColumn,
            textStyle: [expanded ? styles.nameText : styles.labelText, { color: colors.foregroundMuted }],
          }}
        />
        <FootControl expanded={expanded} label={t('v2.apps.account')}>
          <ShellAvatarButton />
        </FootControl>
      </View>
    </GlassSurface>
  )
}

/** Entry box: wide enough for a 10 pt label under a 22 pt glyph, row-high when expanded. */
const ENTRY_HEIGHT = 52
const ROW_HEIGHT = 44

const createStyles = (colors: ColorTokens) =>
  StyleSheet.create({
    rail: { flex: 1, paddingHorizontal: SPACING.sm },
    apps: { flex: 1 },
    column: { gap: SPACING.sm, paddingVertical: SPACING.md },
    foot: { gap: SPACING.sm, paddingVertical: SPACING.md },
    toggle: { height: ROW_HEIGHT, justifyContent: 'center', alignItems: 'center' },
    toggleEnd: { alignItems: 'flex-end', paddingRight: SPACING.md },
    entryColumn: {
      minHeight: ENTRY_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      paddingHorizontal: SPACING.xs,
      borderRadius: RADIUS.xl,
    },
    entryRow: {
      minHeight: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: SPACING.lg,
      paddingHorizontal: SPACING.md,
      borderRadius: RADIUS.xl,
    },
    // The bottom bar's lit state: a wash of the accent, with the `primaryFill` face.
    lit: { backgroundColor: withAlpha(colors.primary, 0.2) },
    glyph: { width: SHELL_RAIL_ICON_SIZE, height: SHELL_RAIL_ICON_SIZE, alignItems: 'center', justifyContent: 'center' },
    labelText: { fontSize: SHELL_RAIL_LABEL_SIZE, maxWidth: '100%' },
    nameText: { flex: 1, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  })
