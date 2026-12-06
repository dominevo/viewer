/**
 * AppSections — the section selector of an addon app (host API 4, planning#960 §2.2). The app
 * lists 1..4 sections; the kit draws the viewer's own bottom bar (same glass capsule, pill and
 * glyph faces as `BottomNavBar`) under 720 px and a side list from 720 px, appends a Settings entry
 * only when the app has something to show for this user, hides the selector while a pushed screen
 * is mounted (`useAppSectionsHidden`) and keeps the active section in memory per `stateKey` so a remount returns to it (lost on app restart; never written to disk).
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { GlassGroup, GlassSurface } from '../components/ui/GlassSurface.js'
import { MenuRow } from '../components/ui/MenuRow.js'
import { SlidingGlassPill } from '../components/ui/SlidingGlassPill.js'
import { hapticTap } from '../lib/haptics.js'
import { log } from '../lib/logger.js'
import { BOTTOM_NAV_ROW_HEIGHT, BOTTOM_NAV_SIDE_MARGIN, bottomNavFootprint, bottomNavPaddingBottom } from '../navigation/bottom-nav-metrics.js'
import { TabFace } from '../navigation/BottomNavBar.js'
import { tabPillTarget } from '../navigation/tab-pill.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { useIsAdmin } from '../data/use-me.js'
import {
  SETTINGS_SECTION_ID,
  checkSections,
  chromeFor,
  rememberActiveSection,
  resolveActive,
  restoreActiveSection,
  settingsEntryVisible,
  toggleHidden,
  type SectionDecl,
} from './app-sections-model.js'
import { registerHostBack } from './host-back.js'
import { kitIconFor, type KitHeaderAction, type KitIconName } from './kit-shell.js'
import { SettingsSchemaForm } from './kit-settings-form.js'
import { ScreenToolbar } from './kit-toolbar.js'

const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__

export interface KitAppSection {
  readonly id: string
  /** Already translated. */
  readonly label: string
  /** Required: a section without an icon is refused in development. */
  readonly icon: KitIconName
  /** Unread / attention: a dot, or a count. */
  readonly badge?: boolean | number
  readonly render: () => React.ReactElement
}

export interface KitAppSettings {
  /** Addon settings drawn from the hub's schema (admin only). */
  readonly schema?: { readonly addonId: string; readonly cap: string; readonly sectionIds?: readonly string[] }
  /** App-specific rows above the schema form (a hub picker, per-user preferences). */
  readonly render?: () => React.ReactElement
}

export interface AppSectionsProps {
  /** 1..4, order = bar order. */
  readonly sections: readonly KitAppSection[]
  /** The section shown first when none was restored. */
  readonly initial?: string
  readonly settings?: KitAppSettings
  readonly onChange?: (id: string) => void
  /** Where the active section is kept between mounts; default `app`. Give each app its own when several are open. */
  readonly stateKey?: string
}

interface SectionsContextValue {
  readonly setHidden: (owner: string, hidden: boolean) => void
  readonly settingsAction: KitHeaderAction | null
}

const SectionsContext = createContext<SectionsContextValue | null>(null)

/** For a pushed screen (an editor, a detail): hide the selector while mounted with `hidden` true, restore it on unmount. */
export function useAppSectionsHidden(hidden: boolean): void {
  const owner = useId()
  const ctx = useContext(SectionsContext)
  const setHidden = ctx?.setHidden
  useEffect(() => {
    setHidden?.(owner, hidden)
    return () => setHidden?.(owner, false)
  }, [owner, hidden, setHidden])
}

/**
 * A one-section app has no selector: its Settings (when it has content) is this toolbar action, for
 * the app's own `ScreenToolbar`. `null` in every other case.
 */
export function useAppSectionsSettingsAction(): KitHeaderAction | null {
  return useContext(SectionsContext)?.settingsAction ?? null
}

export function AppSections({ sections, initial, settings, onChange, stateKey = 'app' }: AppSectionsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const isAdmin = useIsAdmin()
  const checked = useMemo(() => checkSections(sections, { dev: isDev() }), [sections])
  useEffect(() => {
    if (checked.problems.length > 0) log.warn('plugin', 'AppSections refused part of its sections', { problems: checked.problems })
  }, [checked.problems])
  const kept = checked.sections
  const settingsVisible = settingsEntryVisible({ hasRender: settings?.render !== undefined, hasSchema: settings?.schema !== undefined, isAdmin })
  const entries = useMemo(
    () => [...kept.map((s): SectionDecl => s), ...(settingsVisible && kept.length > 1 ? [{ id: SETTINGS_SECTION_ID, label: t('v2.appSections.settings'), icon: 'settings' }] : [])],
    [kept, settingsVisible, t],
  )
  // A one-section app reaches Settings from its toolbar, so Settings is a destination there too.
  const destinations = settingsVisible ? [...kept.map((s) => s.id), SETTINGS_SECTION_ID] : kept.map((s) => s.id)
  const [active, setActive] = useState(() => resolveActive({ restored: restoreActiveSection(stateKey), initial, entries: destinations.map((id) => ({ id })) }))
  const current = destinations.includes(active) ? active : resolveActive({ restored: undefined, initial, entries: destinations.map((id) => ({ id })) })

  const select = useCallback(
    (id: string): void => {
      if (id === current) return
      hapticTap()
      setActive(id)
      rememberActiveSection(stateKey, id)
      onChange?.(id)
    },
    [current, onChange, stateKey],
  )

  const [hiddenOwners, setHiddenOwners] = useState<readonly string[]>([])
  const setHidden = useCallback((owner: string, hidden: boolean): void => setHiddenOwners((prev) => toggleHidden(prev, owner, hidden)), [])
  const chrome = chromeFor({ sectionCount: kept.length, settingsVisible, hiddenCount: hiddenOwners.length, width })
  const single = kept.length === 1
  const settingsAction = useMemo<KitHeaderAction | null>(
    () => (chrome.settingsAsAction ? { id: 'app-settings', icon: 'settings', label: t('v2.appSections.settings'), onPress: () => select(SETTINGS_SECTION_ID) } : null),
    [chrome.settingsAsAction, t, select],
  )
  const ctx = useMemo<SectionsContextValue>(() => ({ setHidden, settingsAction }), [setHidden, settingsAction])

  // A one-section app's Settings is a pushed screen: Back returns to the section.
  const inSingleSettings = single && current === SETTINGS_SECTION_ID
  useEffect(() => {
    if (!inSingleSettings) return undefined
    return registerHostBack(() => {
      select(kept[0]?.id ?? '')
      return true
    })
  }, [inSingleSettings, select, kept])

  const footprint = chrome.nav === 'bottom' ? bottomNavFootprint({ visible: true, insetBottom: insets.bottom }) : 0
  const section = kept.find((s) => s.id === current)
  const body =
    current === SETTINGS_SECTION_ID ? (
      <SettingsView settings={settings} isAdmin={isAdmin} onBack={single ? () => select(kept[0]?.id ?? '') : undefined} />
    ) : (
      (section?.render() ?? null)
    )

  return (
    <SectionsContext.Provider value={ctx}>
      <View style={[styles.root, chrome.nav === 'side' ? styles.sideRoot : null, { backgroundColor: colors.background }]} testID="app-sections">
        {chrome.nav === 'side' ? (
          <View style={[styles.sideList, { borderRightColor: colors.border }]} testID="app-sections-side">
            {entries.map((entry) => (
              <MenuRow key={entry.id} icon={kitIconFor(entry.icon)} label={entry.label} selected={entry.id === current} onPress={() => select(entry.id)} testID={`app-section-${entry.id}`} />
            ))}
          </View>
        ) : null}
        <View style={[styles.content, { paddingBottom: footprint }]}>{body}</View>
        {chrome.nav === 'bottom' ? (
          <SectionsBottomBar entries={entries} sections={kept} active={current} insetBottom={insets.bottom} onSelect={select} />
        ) : null}
      </View>
    </SectionsContext.Provider>
  )
}

function SettingsView({ settings, isAdmin, onBack }: { readonly settings: KitAppSettings | undefined; readonly isAdmin: boolean; readonly onBack: (() => void) | undefined }): React.JSX.Element {
  const { t } = useTranslation()
  return (
    <View style={styles.content}>
      <ScreenToolbar title={t('v2.appSections.settings')} {...(onBack === undefined ? {} : { onBack })} />
      <ScrollView contentContainerStyle={styles.settingsBody} keyboardShouldPersistTaps="handled">
        {settings?.render?.()}
        {settings?.schema !== undefined && isAdmin ? <SettingsSchemaForm addonId={settings.schema.addonId} cap={settings.schema.cap} {...(settings.schema.sectionIds === undefined ? {} : { sectionIds: settings.schema.sectionIds })} /> : null}
      </ScrollView>
    </View>
  )
}

interface BarProps {
  readonly entries: readonly SectionDecl[]
  readonly sections: readonly KitAppSection[]
  readonly active: string
  readonly insetBottom: number
  readonly onSelect: (id: string) => void
}

/** The viewer's glass capsule over the section entries: same metrics, pill and faces as `BottomNavBar`. */
function SectionsBottomBar({ entries, sections, active, insetBottom, onSelect }: BarProps): React.JSX.Element {
  const { colors } = useTheme()
  const [rowWidth, setRowWidth] = useState(0)
  const pill = tabPillTarget(active, entries.map((e) => ({ segment: e.id })), rowWidth)
  return (
    <View
      testID="app-sections-bar"
      pointerEvents="box-none"
      style={[styles.bar, { height: bottomNavFootprint({ visible: true, insetBottom }), paddingBottom: bottomNavPaddingBottom(insetBottom) }]}
    >
      <GlassGroup>
        <GlassSurface variant="bar" style={styles.capsule} contentStyle={styles.capsuleRow}>
          <View style={styles.items} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
            {rowWidth > 0 ? <SlidingGlassPill target={pill} testID="app-sections-pill" /> : null}
            {entries.map((entry) => {
              const badge = sections.find((s) => s.id === entry.id)?.badge
              return (
                <Pressable
                  key={entry.id}
                  testID={`app-section-${entry.id}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: entry.id === active }}
                  accessibilityLabel={entry.label}
                  onPress={() => onSelect(entry.id)}
                  style={styles.item}
                >
                  <TabFace icon={kitIconFor(entry.icon)} label={entry.label} active={entry.id === active} />
                  {badge === undefined || badge === false ? null : (
                    <View style={[styles.badge, { backgroundColor: colors.danger }]} testID={`app-section-${entry.id}-badge`}>
                      {typeof badge === 'number' ? <Text style={[styles.badgeText, { color: colors.primaryForeground }]}>{badge > 99 ? '99+' : String(badge)}</Text> : null}
                    </View>
                  )}
                </Pressable>
              )
            })}
          </View>
        </GlassSurface>
      </GlassGroup>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  sideRoot: { flexDirection: 'row' },
  content: { flex: 1 },
  sideList: { width: 220, padding: SPACING.md, gap: SPACING.xs, borderRightWidth: StyleSheet.hairlineWidth },
  settingsBody: { padding: SPACING.lg, gap: SPACING.lg },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: BOTTOM_NAV_SIDE_MARGIN, justifyContent: 'flex-end' },
  capsule: { height: BOTTOM_NAV_ROW_HEIGHT },
  capsuleRow: { flexDirection: 'row', alignItems: 'center', height: BOTTOM_NAV_ROW_HEIGHT, padding: SPACING.sm },
  items: { flex: 1, flexDirection: 'row', alignSelf: 'stretch' },
  item: { display: 'flex', flex: 1, alignSelf: 'stretch' },
  badge: { position: 'absolute', top: SPACING.xs, right: '28%', minWidth: 8, height: 8, borderRadius: 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  badgeText: { fontSize: 9 },
})
