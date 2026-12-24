/**
 * ShellRail — the shell rail of a tablet and a desktop window. Collapsed (72 px) every entry is an
 * icon alone (its name is the accessibility label), lit like the floating bottom bar's entry; expanded (260 px, a toggle at the top, remembered per device) it is icon + name in
 * one row and PUSHES the content. Apps at the top (the hub's list, the active one lit), General
 * settings, the Activity button (while the centre has something to show) and the avatar at the
 * foot, in every app. No search, no viewer navigation: the Viewer's own tabs are its bottom bar.
 * The app selector is not drawn while a list that answered offers a single app.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Platform, Pressable, type LayoutChangeEvent, ScrollView, StyleSheet, Text, View } from 'react-native'
import { usePathname } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { ActivityButton } from '../activity/ActivityButton.js'
import { GlassSurface } from '../components/ui/GlassSurface.js'
import { hapticTap } from '../lib/haptics.js'
import { Layers, PanelLeftClose, PanelLeftOpen, Settings } from '../lib/icons.js'
import { selectRailExpanded, useShellRailStore } from '../store/shell-rail-store.js'
import { useTheme } from '../theme/theme-provider.js'
import { accentInk, RADIUS, SPACING, TYPOGRAPHY, withAlpha, type ColorTokens } from '../theme/tokens.js'
import { AppIconView } from './AppIconView.js'
import { useEditAppsStore } from './edit-apps-store.js'
import { moveVisibleApp } from './app-prefs.js'
import { bindContextMenu } from './rail-drag-controller.js'
import { shiftFor } from './rail-reorder.js'
import { useRailDrag, type RailPointerEvent } from './use-rail-drag.js'
import { useAppPrefsStore } from '../store/app-prefs-store.js'
import { AppIncompatMark } from './AppIncompatMark.js'
import { SHELL_RAIL_ICON_SIZE, shellRailWidth } from './shell-rail-metrics.js'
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
  /** A long press (the app entries: opens "Edit apps"). */
  readonly onLongPress?: () => void
  /** The glyph, drawn at the bottom bar's size in the colour it is handed. */
  readonly icon: (color: string) => React.ReactNode
  /** A mark on the glyph's corner (the incompatible-app warning). */
  readonly mark?: React.ReactNode
  /** Drag to reorder (desktop web): the entry is measured, and a pointer press may lift it. */
  readonly onLayout?: (e: LayoutChangeEvent) => void
  /** The rendered node, so a press can read where the entry sits now. */
  readonly onNode?: (node: unknown) => void
  readonly onPointerDown?: (e: RailPointerEvent) => void
  /** Right click (desktop web). */
  readonly onContextMenu?: () => void
  /** Carried by the pointer, `dy` from its slot. */
  readonly liftedBy?: number
  /** Stepped aside to open the gap the carried entry would land in. */
  readonly shiftBy?: number
}

/** One rail entry: the icon alone when collapsed, icon beside name when expanded. */
function RailEntry({ testID, label, accessibilityLabel, expanded, selected, role, onPress, onLongPress, icon, mark, onLayout, onNode, onPointerDown, onContextMenu, liftedBy, shiftBy }: RailEntryProps): React.JSX.Element {
  const { colors, mode } = useTheme()
  const styles = useMemo(() => createStyles(colors), [colors])
  const color = selected ? accentInk(mode) : colors.foregroundMuted
  const ref = useRef<React.ComponentRef<typeof Pressable>>(null)
  useEffect(() => {
    // A right click is a DOM event the native View props do not carry: hear it on the node itself.
    const node: unknown = ref.current
    if (Platform.OS !== 'web' || onContextMenu === undefined || typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) return
    return bindContextMenu(node, onContextMenu)
  }, [onContextMenu])
  useEffect(() => {
    onNode?.(ref.current)
    return () => onNode?.(null)
  }, [onNode])
  const gliding = shiftBy !== undefined
  useLayoutEffect(() => {
    // The neighbours glide one slot while an entry is carried (RN's style types carry no transition); the carried one follows the pointer untransitioned, and the glide is off before the drop reorders them so they do not replay it.
    const node: unknown = ref.current
    if (Platform.OS !== 'web' || typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) return
    node.style.transition = gliding ? 'transform 120ms ease-out' : ''
  }, [gliding])
  const lifted = liftedBy !== undefined
  const draggable = onPointerDown !== undefined
  useEffect(() => {
    // The drag affordance: an open hand over an entry, a closed one while it is carried (RN's cursor style has no grab).
    const node: unknown = ref.current
    if (Platform.OS !== 'web' || !draggable || typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) return
    node.style.cursor = lifted ? 'grabbing' : 'grab'
    node.style.userSelect = 'none'
  }, [draggable, lifted])
  return (
    <Pressable
      ref={ref}
      testID={testID}
      onLayout={onLayout}
      onPointerDown={onPointerDown}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      style={[
        expanded ? styles.entryRow : styles.entryColumn,
        selected ? styles.lit : null,
        lifted ? [styles.lifted, { transform: [{ translateY: liftedBy }] }] : null,
        shiftBy !== undefined && shiftBy !== 0 ? { transform: [{ translateY: shiftBy }] } : null,
      ]}
    >
      <View style={styles.glyph}>
        {icon(color)}
        {mark}
      </View>
      {expanded ? (
        <Text numberOfLines={1} style={[styles.nameText, { color }]}>
          {label}
        </Text>
      ) : null}
    </Pressable>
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
  const openEditApps = useEditAppsStore((s) => s.openSheet)
  // General settings is the shell's own page: lit whichever app it is open over (planning#1267).
  const onGeneral = pathname.startsWith(GENERAL_SETTINGS_PATH)
  const expanded = useShellRailStore(selectRailExpanded)
  const hydrated = useShellRailStore((s) => s.hydrated)
  const toggle = useShellRailStore((s) => s.toggle)
  const hydrate = useShellRailStore((s) => s.hydrate)
  const prefs = useAppPrefsStore((s) => s.prefs)
  const setPrefs = useAppPrefsStore((s) => s.setPrefs)
  const appIds = useMemo(() => shell.apps.map((app) => app.id), [shell.apps])
  // A drop saves at once, per account, through the same store "Edit apps" saves to.
  const onDrop = useCallback((id: string, to: number) => setPrefs(moveVisibleApp(shell.allApps, prefs, id, to)), [shell.allApps, prefs, setPrefs])
  const railDrag = useRailDrag(appIds, onDrop)
  useEffect(() => {
    void hydrate()
  }, [hydrate])
  const ToggleIcon = expanded ? PanelLeftClose : PanelLeftOpen
  // Until the stored choice has been read the rail is an empty box at the width everything else
  // subtracts, so a stored "expanded" never flashes through the collapsed layout.
  if (!hydrated) return <View testID="shell-rail-pending-width" style={{ width: shellRailWidth(false) + insets.left }} />

  return (
    // ui-check-ok: a vertical, full-height rail with a scrolling, reorderable list; GlassActionBar is a horizontal bar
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
            {shell.apps.map((app, index) => {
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
                  onPress={() => {
                    if (!railDrag.consumedClick()) goApp(app.id)
                  }}
                  onLongPress={() => {
                    if (railDrag.allowsLongPress() && !railDrag.consumedClick()) openEditApps()
                  }}
                  onLayout={(e) => railDrag.onLayout(app.id, e)}
                  onNode={railDrag.onNode(app.id)}
                  onPointerDown={Platform.OS === 'web' ? (e) => railDrag.onPointerDown(app.id, e) : undefined}
                  onContextMenu={Platform.OS === 'web' ? openEditApps : undefined}
                  liftedBy={railDrag.drag?.id === app.id ? railDrag.drag.dy : undefined}
                  shiftBy={railDrag.drag === null || railDrag.drag.id === app.id ? undefined : shiftFor(index, railDrag.drag.from, railDrag.drag.target, railDrag.drag.stride)}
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
          caption={
            expanded
              ? { text: t('v2.activity.title'), rowStyle: styles.entryRow, textStyle: [styles.nameText, { color: colors.foregroundMuted }] }
              : undefined
          }
        />
        <ShellAvatarButton
          caption={
            expanded
              ? { text: t('v2.apps.account'), rowStyle: styles.entryRow, textStyle: [styles.nameText, { color: colors.foregroundMuted }] }
              : undefined
          }
        />
      </View>
    </GlassSurface>
  )
}

/** Entry box: a 28 pt glyph with room around it, row-high when expanded. */
const ENTRY_HEIGHT = 48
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
    // The bottom bar's lit state: a wash of the accent, with the `accentInk` face.
    lit: { backgroundColor: withAlpha(colors.primary, 0.2) },
    // The carried entry looks as it does at rest (its selection kept, same width and inset, so the rail never clips it) and rides above its neighbours on a soft shadow (`mediaBlack`, the drop-shadow token).
    lifted: { zIndex: 10, boxShadow: `0 4px 10px ${withAlpha(colors.mediaBlack, 0.35)}` },
    glyph: { width: SHELL_RAIL_ICON_SIZE, height: SHELL_RAIL_ICON_SIZE, alignItems: 'center', justifyContent: 'center' },
    nameText: { flex: 1, fontSize: TYPOGRAPHY.size.md, fontWeight: TYPOGRAPHY.weight.medium },
  })
