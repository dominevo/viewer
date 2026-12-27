/**
 * AppSections — the section selector of an addon app (host API 4, planning#960 §2.2). The app
 * lists 1..6 sections (4 before host API 26, 5 before 32); the kit draws the viewer's own bottom bar (the same `BottomNavCapsule` as `BottomNavBar`) always at the bottom (width-capped on a large window, no side list), appends a Settings entry
 * only when the app has something to show for this user and the bar has room (never more than six entries: with six sections, as with one, Settings is the toolbar action and a pushed screen), hides the selector while a pushed screen
 * is mounted (`useAppSectionsHidden`) and reopens on the section the person left, also after a restart (`app-sections-scope.ts`).
 */
import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslation } from 'react-i18next'

import { KitScreenScroll } from '../components/ui/KitScreenScroll.js'
import { hapticTap } from '../lib/haptics.js'
import { log } from '../lib/logger.js'
import { BottomNavInsetProvider } from '../navigation/bottom-nav-inset.js'
import { fitBottomNav, slotPillTarget } from '../navigation/bottom-nav-fit.js'
import { BOTTOM_NAV_LABEL_SIZE, BOTTOM_NAV_MIN_LABEL_SIZE, bottomNavCompact, bottomNavFootprint } from '../navigation/bottom-nav-metrics.js'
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
  remembersSection,
  resolveActive,
  settingsBackTarget,
  settingsEntryVisible,
  settingsPlacement,
  settingsPushedOverBar,
  toggleHidden,
  type SectionDecl,
  type SettingsPlacement,
} from './app-sections-model.js'
import { SectionScopeContext } from './app-sections-scope.js'
import { registerHostBack } from './host-back.js'
import { useFrameVisible } from './kit-frame.js'
import { kitIconFor, type KitHeaderAction, type KitIconName } from './kit-shell.js'
import { SettingsSchemaForm } from './kit-settings-form.js'
import { ScreenToolbar } from './kit-toolbar.js'
import { RestoreGuard, useProvedOpening } from './restore-guard.js'

/** How long after the app opened a remembered section may still take the screen: what an app offers can depend on what the hub answers. */
export const SECTION_AWAITED_MS = 5_000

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
  /** 1..6 (`KIT_MAX_APP_SECTIONS`; a host before API 26 keeps the first 4, one before 32 the first 5), order = bar order. */
  readonly sections: readonly KitAppSection[]
  /** The section shown first when none was restored. */
  readonly initial?: string
  readonly settings?: KitAppSettings
  readonly onChange?: (id: string) => void
  /** Names a place of the app within one run; default `app`. A new key asks for `initial`, one used before returns to what it showed. The first one opens where the person left the app. */
  readonly stateKey?: string
  /**
   * Host API 9: a node that stays mounted whichever section is active (a terminal, a player, a session
   * strip). It fills the area above the sections and below the bottom bar, takes touches only where it
   * draws something (`box-none`), reads the bar's footprint through `useKitBottomInset()`, and may call
   * `useAppSectionsHidden` like a pushed screen. It decides itself what to draw in each section.
   */
  readonly persistent?: React.ReactNode
}

/** Where the app's Settings is: a bar entry, the toolbar action, or nowhere (nothing in it for this user). */
export type KitAppSettingsPlacement = SettingsPlacement

interface SectionsContextValue {
  readonly setHidden: (owner: string, hidden: boolean) => void
  readonly settingsAction: KitHeaderAction | null
  readonly placement: KitAppSettingsPlacement
}

/** What the bar shows under one `stateKey`. */
interface SectionPlace {
  readonly key: string
  readonly active: string
  /** The remembered section, while the app does not offer it (yet). */
  readonly awaited: string | undefined
  /** `active` is the remembered section and the person has not picked one since. */
  readonly restored: boolean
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
 * A one-section app has no selector, and a six-section app has no room left in it: their Settings
 * (when it has content) is this toolbar action, for the app's own `ScreenToolbar`. `null` in every other case.
 */
export function useAppSectionsSettingsAction(): KitHeaderAction | null {
  return useContext(SectionsContext)?.settingsAction ?? null
}

/** Host API 32: which of the three cases the app is in, so it never has to work it out from a number of sections. */
export function useAppSectionsSettingsPlacement(): KitAppSettingsPlacement {
  return useContext(SectionsContext)?.placement ?? 'none'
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
  const placement = settingsPlacement(placementInput)
  const settingsIsEntry = placement === 'entry'
  const entries = useMemo(
    () => [...kept.map((s): SectionDecl => s), ...(settingsIsEntry ? [{ id: SETTINGS_SECTION_ID, label: t('v2.appSections.settings'), icon: 'settings' }] : [])],
    [kept, settingsIsEntry, t],
  )
  // An app whose Settings is a toolbar action reaches it from there, so Settings is a destination there too.
  const destinations = settingsVisible ? [...kept.map((s) => s.id), SETTINGS_SECTION_ID] : kept.map((s) => s.id)
  const scope = useContext(SectionScopeContext)
  const fallback = resolveActive({ restored: undefined, initial, entries: destinations.map((id) => ({ id })) })
  const openOn = (): SectionPlace => {
    const recalled = scope?.recall(stateKey)
    const restored = recalled !== undefined && destinations.includes(recalled)
    return { key: stateKey, active: restored ? recalled : fallback, awaited: restored ? undefined : recalled, restored }
  }
  const [held, setPlace] = useState(openOn)
  // Settled while rendering, so no other section is drawn in between: a new key, or the awaited section has come.
  let place = held
  if (held.key !== stateKey) place = openOn()
  else if (held.awaited !== undefined && destinations.includes(held.awaited)) place = { key: stateKey, active: held.awaited, awaited: undefined, restored: true }
  if (place !== held) setPlace(place)
  const { active, awaited, restored } = place
  const setActive = useCallback((id: string): void => setPlace((prev) => ({ key: prev.key, active: id, awaited: undefined, restored: false })), [])
  const memory = scope?.memory ?? undefined
  // The section a pushed Settings was opened from: where its Back returns.
  const [returnTo, setReturnTo] = useState<string | undefined>(undefined)
  const backTarget = settingsBackTarget({ returnTo, initial, sections: kept })
  // A Settings pushed over the bar that stops having content (the user is no longer an admin) closes like its Back.
  const closedUnderneath = active === SETTINGS_SECTION_ID && !settingsVisible && settingsPushedOverBar(kept.length) ? backTarget : undefined
  const current = destinations.includes(active) ? active : (closedUnderneath ?? fallback)
  const latestOnChange = useRef(onChange)
  useEffect(() => {
    latestOnChange.current = onChange
  })
  // Settled in state, so Settings does not reopen by itself when it has content again; the app is told as for a Back.
  useEffect(() => {
    if (closedUnderneath === undefined) return
    setActive(closedUnderneath)
    latestOnChange.current?.(closedUnderneath)
  }, [closedUnderneath, setActive])

  useEffect(() => {
    if (awaited === undefined) return undefined
    const timer = setTimeout(() => setPlace((prev) => ({ ...prev, awaited: undefined })), SECTION_AWAITED_MS)
    return () => clearTimeout(timer)
  }, [awaited])
  // An app that keeps the section itself still believes it is on `initial`.
  const told = restored && active !== fallback ? active : undefined
  useEffect(() => {
    if (told !== undefined) latestOnChange.current?.(told)
  }, [stateKey, told])
  useProvedOpening(memory, restored)
  const keepable = remembersSection({ ...placementInput, id: current })
  useEffect(() => {
    if (scope === null || !keepable) return
    const requested = scope.isRequest(stateKey)
    scope.shown(stateKey, awaited ?? current)
    if (requested) scope.memory?.remember(current)
  }, [scope, stateKey, awaited, current, keepable])
  const dropRestored = (error: Error): void => {
    log.warn('plugin', 'the remembered section failed to render; dropped, starting on the default', { section: active, error: error.message })
    memory?.forget()
    setActive(fallback)
  }

  const select = useCallback(
    (id: string): void => {
      if (id === current) return
      hapticTap()
      if (id === SETTINGS_SECTION_ID) setReturnTo(current)
      setActive(id)
      if (remembersSection({ ...placementInput, id })) memory?.remember(id)
      onChange?.(id)
    },
    [current, onChange, memory, placementInput, setActive],
  )

  const [hiddenOwners, setHiddenOwners] = useState<readonly string[]>([])
  const setHidden = useCallback((owner: string, hidden: boolean): void => setHiddenOwners((prev) => toggleHidden(prev, owner, hidden)), [])
  const settingsOpen = current === SETTINGS_SECTION_ID
  const chrome = chromeFor({ ...placementInput, hiddenCount: hiddenOwners.length, settingsOpen })
  const settingsAction = useMemo<KitHeaderAction | null>(
    () => (chrome.settingsAsAction ? { id: 'app-settings', icon: 'settings', label: t('v2.appSections.settings'), onPress: () => select(SETTINGS_SECTION_ID) } : null),
    [chrome.settingsAsAction, t, select],
  )
  const ctx = useMemo<SectionsContextValue>(() => ({ setHidden, settingsAction, placement }), [setHidden, settingsAction, placement])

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
          <View style={styles.content}>
            <RestoreGuard restored={restored} onRestoreFailed={dropRestored}>
              {body}
            </RestoreGuard>
          </View>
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
  const compact = bottomNavCompact(entries.length)
  const { fontScale } = useWindowDimensions()
  const [rowWidth, setRowWidth] = useState(0)
  const [measured, setMeasured] = useState<Readonly<Record<string, number>>>({})
  const labels = entries.map((e) => e.label)
  const fit = compact ? fitBottomNav({ rowWidth, labelWidths: labels.map((label) => measured[label]), fontScale }) : null
  // Drawn at the smallest size until the labels are measured, a frame later: never cut, never overlapping.
  const labelSize = compact ? { labelSize: fit?.labelSize ?? BOTTOM_NAV_MIN_LABEL_SIZE } : {}
  return (
    <BottomNavCapsule
      absolute
      testID="app-sections-bar"
      pillTestID="app-sections-pill"
      insetBottom={insetBottom}
      compact={compact}
      onRowWidth={setRowWidth}
      pillFor={(width) => (fit === null ? tabPillTarget(active, entries.map((e) => ({ segment: e.id })), width) : slotPillTarget(entries.findIndex((e) => e.id === active), fit.slots))}
    >
      {compact ? <LabelProbe labels={labels} onWidth={(label, width) => setMeasured((prev) => (prev[label] === width ? prev : { ...prev, [label]: width }))} /> : null}
      {entries.map((entry, index) => {
        const badge = sections.find((s) => s.id === entry.id)?.badge
        return (
          <Pressable
            key={entry.id}
            testID={`app-section-${entry.id}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: entry.id === active }}
            accessibilityLabel={entry.label}
            onPress={() => onSelect(entry.id)}
            style={fit === null ? bottomNavItemStyle : [bottomNavItemStyle, { flex: fit.slots[index] }]}
          >
            <TabFace icon={kitIconFor(entry.icon)} label={entry.label} active={entry.id === active} {...labelSize} />
            {badge === undefined || badge === false ? null : (
              <View style={[styles.badge, { backgroundColor: colors.danger }]} testID={`app-section-${entry.id}-badge`}>
                {typeof badge === 'number' ? <Text style={[styles.badgeText, { color: colors.dangerOn }]} allowFontScaling={!compact}>{badge > 99 ? '99+' : String(badge)}</Text> : null}
              </View>
            )}
          </Pressable>
        )
      })}
    </BottomNavCapsule>
  )
}

/** The labels at the bar's usual size, drawn nowhere and read by nobody: only their widths are wanted. */
function LabelProbe({ labels, onWidth }: { readonly labels: readonly string[]; readonly onWidth: (label: string, width: number) => void }): React.JSX.Element {
  return (
    <View style={styles.probe} pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" testID="app-sections-label-probe">
      <View style={styles.probeRow}>
        {[...new Set(labels)].map((label) => (
          <Text key={label} style={styles.probeLabel} numberOfLines={1} allowFontScaling={false} onLayout={(e) => onWidth(label, e.nativeEvent.layout.width)}>
            {label}
          </Text>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { flex: 1 },
  persistent: { ...StyleSheet.absoluteFill },
  settingsBody: { padding: SPACING.lg, gap: SPACING.lg },
  // Wide enough that no label is squeezed by its neighbours while it is measured.
  probe: { position: 'absolute', width: 0, height: 0, overflow: 'hidden', opacity: 0 },
  probeRow: { flexDirection: 'row', width: 4000 },
  probeLabel: { fontSize: BOTTOM_NAV_LABEL_SIZE, flexShrink: 0 },
  badge: { position: 'absolute', top: SPACING.xs, right: '28%', minWidth: 8, height: 8, borderRadius: 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  badgeText: { fontSize: 9 },
})
