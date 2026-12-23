/**
 * AppSections — the section selector of an addon app (host API 4, planning#960 §2.2). The app
 * lists 1..5 sections (4 before host API 26); the kit draws the viewer's own bottom bar (the same `BottomNavCapsule` as `BottomNavBar`) always at the bottom (width-capped on a large window, no side list), appends a Settings entry
 * only when the app has something to show for this user and the bar has room (never more than five entries: with five sections, as with one, Settings is the toolbar action and a pushed screen), hides the selector while a pushed screen
 * is mounted (`useAppSectionsHidden`) and keeps the active section in memory per `stateKey` so a remount returns to it (lost on app restart; never written to disk).
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { KitScreenScroll } from '../components/ui/KitScreenScroll.js'
import { hapticTap } from '../lib/haptics.js'
import { log } from '../lib/logger.js'
import { BottomNavInsetProvider } from '../navigation/bottom-nav-inset.js'
import { bottomNavFootprint } from '../navigation/bottom-nav-metrics.js'
import { TabFace } from '../navigation/BottomNavBar.js'
import { BottomNavCapsule, bottomNavItemStyle } from '../navigation/BottomNavCapsule.js'
import { tabPillTarget } from '../navigation/tab-pill.js'
import { useTheme } from '../theme/theme-provider.js'
import { SPACING } from '../theme/tokens.js'
import { useIsAdmin } from '../data/use-me.js'
import {
  SETTINGS_SECTION_ID,
  checkSections,
  chromeFor,
  rememberActiveSection,
  remembersSection,
  resolveActive,
  restoreActiveSection,
  settingsBackTarget,
  settingsEntryVisible,
  settingsPlacement,
  settingsPushedOverBar,
  toggleHidden,
  type SectionDecl,
} from './app-sections-model.js'
import { registerHostBack } from './host-back.js'
import { useFrameVisible } from './kit-frame.js'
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
  /** 1..5 (`KIT_MAX_APP_SECTIONS`; a host before API 26 keeps the first 4), order = bar order. */
  readonly sections: readonly KitAppSection[]
  /** The section shown first when none was restored. */
  readonly initial?: string
  readonly settings?: KitAppSettings
  readonly onChange?: (id: string) => void
  /** Where the active section is kept between mounts; default `app`. Give each app its own when several are open. */
  readonly stateKey?: string
  /**
   * Host API 9: a node that stays mounted whichever section is active (a terminal, a player, a session
   * strip). It fills the area above the sections and below the bottom bar, takes touches only where it
   * draws something (`box-none`), reads the bar's footprint through `useKitBottomInset()`, and may call
   * `useAppSectionsHidden` like a pushed screen. It decides itself what to draw in each section.
   */
  readonly persistent?: React.ReactNode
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
 * A one-section app has no selector, and a five-section app has no room left in it: their Settings
 * (when it has content) is this toolbar action, for the app's own `ScreenToolbar`. `null` in every other case.
 */
export function useAppSectionsSettingsAction(): KitHeaderAction | null {
  return useContext(SectionsContext)?.settingsAction ?? null
}

export function AppSections({ sections, initial, settings, onChange, stateKey = 'app', persistent }: AppSectionsProps): React.JSX.Element {
  const { t } = useTranslation()
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const isAdmin = useIsAdmin()
  const checked = useMemo(() => checkSections(sections, { dev: isDev() }), [sections])
  useEffect(() => {
    if (checked.problems.length > 0) log.warn('plugin', 'AppSections refused part of its sections', { problems: checked.problems })
  }, [checked.problems])
  const kept = checked.sections
  const settingsVisible = settingsEntryVisible({ hasRender: settings?.render !== undefined, hasSchema: settings?.schema !== undefined, isAdmin })
  const placementInput = useMemo(() => ({ sectionCount: kept.length, settingsVisible }), [kept.length, settingsVisible])
  const settingsIsEntry = settingsPlacement(placementInput) === 'entry'
  const entries = useMemo(
    () => [...kept.map((s): SectionDecl => s), ...(settingsIsEntry ? [{ id: SETTINGS_SECTION_ID, label: t('v2.appSections.settings'), icon: 'settings' }] : [])],
    [kept, settingsIsEntry, t],
  )
  // An app whose Settings is a toolbar action reaches it from there, so Settings is a destination there too.
  const destinations = settingsVisible ? [...kept.map((s) => s.id), SETTINGS_SECTION_ID] : kept.map((s) => s.id)
  const [active, setActive] = useState(() => resolveActive({ restored: restoreActiveSection(stateKey), initial, entries: destinations.map((id) => ({ id })) }))
  // The section a pushed Settings was opened from: where its Back returns.
  const [returnTo, setReturnTo] = useState<string | undefined>(undefined)
  const backTarget = settingsBackTarget({ returnTo, initial, sections: kept })
  // A Settings pushed over the bar that stops having content (the user is no longer an admin) closes like its Back.
  const closedUnderneath = active === SETTINGS_SECTION_ID && !settingsVisible && settingsPushedOverBar(kept.length) ? backTarget : undefined
  const current = destinations.includes(active) ? active : (closedUnderneath ?? resolveActive({ restored: undefined, initial, entries: destinations.map((id) => ({ id })) }))
  const latestOnChange = useRef(onChange)
  useEffect(() => {
    latestOnChange.current = onChange
  })
  // Settled in state, so Settings does not reopen by itself when it has content again; the app is told as for a Back.
  useEffect(() => {
    if (closedUnderneath === undefined) return
    setActive(closedUnderneath)
    latestOnChange.current?.(closedUnderneath)
  }, [closedUnderneath])

  const select = useCallback(
    (id: string): void => {
      if (id === current) return
      hapticTap()
      if (id === SETTINGS_SECTION_ID) setReturnTo(current)
      setActive(id)
      if (remembersSection({ ...placementInput, id })) rememberActiveSection(stateKey, id)
      onChange?.(id)
    },
    [current, onChange, stateKey, placementInput],
  )

  const [hiddenOwners, setHiddenOwners] = useState<readonly string[]>([])
  const setHidden = useCallback((owner: string, hidden: boolean): void => setHiddenOwners((prev) => toggleHidden(prev, owner, hidden)), [])
  const settingsOpen = current === SETTINGS_SECTION_ID
  const chrome = chromeFor({ ...placementInput, hiddenCount: hiddenOwners.length, settingsOpen })
  const settingsAction = useMemo<KitHeaderAction | null>(
    () => (chrome.settingsAsAction ? { id: 'app-settings', icon: 'settings', label: t('v2.appSections.settings'), onPress: () => select(SETTINGS_SECTION_ID) } : null),
    [chrome.settingsAsAction, t, select],
  )
  const ctx = useMemo<SectionsContextValue>(() => ({ setHidden, settingsAction }), [setHidden, settingsAction])

  // Settings reached from the toolbar is a pushed screen: Back returns to the section it was opened from.
  const frameVisible = useFrameVisible()
  // With no section to return to (an app that kept none) there is no Back: the host's leaves the app.
  const settingsPushed = chrome.settingsAsAction && settingsOpen && backTarget !== undefined
  const leaveSettings = useCallback((): void => {
    if (backTarget !== undefined) select(backTarget)
  }, [select, backTarget])
  // Registered once per opening, the latest callback through a ref (as `useHostBack`): a re-render must not move it above a sub-screen's own handler.
  const latestLeave = useRef(leaveSettings)
  useEffect(() => {
    latestLeave.current = leaveSettings
  })
  useEffect(() => {
    if (!settingsPushed || !frameVisible) return undefined
    return registerHostBack(() => {
      latestLeave.current()
      return true
    })
  }, [settingsPushed, frameVisible])

  const footprint = chrome.nav === 'bottom' ? bottomNavFootprint({ visible: true, insetBottom: insets.bottom }) : 0
  const section = kept.find((s) => s.id === current)
  const body =
    settingsOpen ? (
      <SettingsView settings={settings} isAdmin={isAdmin} onBack={settingsPushed ? leaveSettings : undefined} />
    ) : (
      (section?.render() ?? null)
    )

  return (
    <SectionsContext.Provider value={ctx}>
      <View style={[styles.root, { backgroundColor: colors.background }]} testID="app-sections">
        <BottomNavInsetProvider inset={footprint}>
          <View style={styles.content}>{body}</View>
          {persistent === undefined || persistent === null ? null : (
            <View style={styles.persistent} pointerEvents="box-none" testID="app-sections-persistent">
              {persistent}
            </View>
          )}
        </BottomNavInsetProvider>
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
      <KitScreenScroll contentContainerStyle={styles.settingsBody} keyboardShouldPersistTaps="handled">
        {settings?.render?.()}
        {settings?.schema !== undefined && isAdmin ? <SettingsSchemaForm addonId={settings.schema.addonId} cap={settings.schema.cap} {...(settings.schema.sectionIds === undefined ? {} : { sectionIds: settings.schema.sectionIds })} /> : null}
      </KitScreenScroll>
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

/** The viewer's glass capsule over the section entries: the same `BottomNavCapsule` as `BottomNavBar`. */
function SectionsBottomBar({ entries, sections, active, insetBottom, onSelect }: BarProps): React.JSX.Element {
  const { colors } = useTheme()
  return (
    <BottomNavCapsule
      absolute
      testID="app-sections-bar"
      pillTestID="app-sections-pill"
      insetBottom={insetBottom}
      pillFor={(rowWidth) => tabPillTarget(active, entries.map((e) => ({ segment: e.id })), rowWidth)}
    >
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
            style={bottomNavItemStyle}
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
    </BottomNavCapsule>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1 },
  persistent: { ...StyleSheet.absoluteFill },
  settingsBody: { padding: SPACING.lg, gap: SPACING.lg },
  badge: { position: 'absolute', top: SPACING.xs, right: '28%', minWidth: 8, height: 8, borderRadius: 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  badgeText: { fontSize: 9 },
})
