/**
 * The account SECTIONS: which viewer store contributes what to which account
 * namespace, and how each is read, applied and found in another hub's cache.
 *
 *   viewer.app      settings (account half) · language · reelFilter ·
 *                   reelHighlight · eventsView · overlays (the one global
 *                   overlay document) · appPrefs (order and hidden apps)
 *   viewer.cameras  prefs (names, hidden, order, highlight,
 *                   clip / recording source, accessories)
 *   viewer.rows     choices (the value and the controls people chose for
 *                   their devices' rows: the same store, apart in the account)
 *   viewer.grids    grids (definitions; the layout is per device) ·
 *                   wallSpans (the tile sizes of the derived walls)
 *
 * Every value an account section applies goes through the store's own parser:
 * what arrives from the account is untrusted until then.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import type { AccountNamespace } from './account-settings-port.js'
import type { AccountSection } from './account-settings-sync.js'
import { scopedStorageKey, useServerScopeStore } from '../store/server-scope.js'
import { SETTINGS_ACCOUNT_STORAGE_KEY, useSettingsStore } from '../store/settings-store.js'
import { pickSettingsLevel } from '../store/settings-levels.js'
import {
  LANGUAGE_STORAGE_KEY,
  parseLanguagePreference,
  useLanguageStore,
} from '../store/language-store.js'
import { WALL_SPANS_DEFAULTS, WALL_SPANS_STORAGE_KEY, useWallSpansStore } from '../store/wall-spans-store.js'
import { REEL_DEFAULTS, REEL_FILTER_STORAGE_KEY, useReelFilterStore } from '../store/reel-filter-store.js'
import { REEL_HIGHLIGHT_STORAGE_KEY, useReelHighlightStore } from '../store/reel-highlight-store.js'
import { REEL_HIGHLIGHT_DEFAULTS } from '../store/reel-highlight.js'
import {
  DEFAULTS as EVENTS_DEFAULTS,
  EVENTS_FILTER_STORAGE_KEY,
  eventsViewPrefsOf,
  useEventsFilterStore,
} from '../store/events-filter-store.js'
import { APP_PREFS_STORAGE_KEY, useAppPrefsStore } from '../store/app-prefs-store.js'
import { APP_PREFS_DEFAULTS } from '../apps/app-prefs.js'
import { OVERLAY_CONFIG_STORAGE_KEY, useOverlayConfigStore } from '../store/overlay-config-store.js'
import { OVERLAY_DEFAULTS } from '../components/camera/overlay/overlay-config.js'
import { rowChoicesOf, withRowChoices } from '../accessories/row-choices.js'
import { CAMERA_PREFS_STORAGE_KEY, parseCameraPrefs, useCameraPrefsStore, type AppCameraPrefs } from '../store/camera-prefs-store.js'
import { accountGridsOf, useGridStore } from '../store/grid-store.js'
import { WIDGETS_PREFERENCE_NAMESPACE } from '@dominevo/types/client'
import {
  readCachedWidgetDesigns,
  useWidgetDesignsStore,
} from '../store/widget-designs-store.js'
import { SYSTEM_WIDGETS_NAMESPACE, readCachedSystemWidgets, useSystemWidgetsStore } from '../store/system-widgets-store.js'

/** The slice of a zustand store a section needs. */
interface StoreLike<S> {
  getState(): S
  subscribe(listener: (state: S, previous: S) => void): () => void
}

interface SectionSpec<S> {
  readonly namespace: AccountNamespace
  readonly name: string
  readonly store: StoreLike<S>
  /** The slice whose identity changes on every edit (cheap change test). */
  readonly slice: (state: S) => unknown
  readonly scope: (state: S) => string | null
  readonly read: (state: S) => unknown
  readonly apply: (value: unknown) => void
  readonly readCached: (serverId: string) => Promise<unknown>
}

function section<S>(spec: SectionSpec<S>): AccountSection {
  return {
    namespace: spec.namespace,
    name: spec.name,
    scope: () => spec.scope(spec.store.getState()),
    read: () => spec.read(spec.store.getState()),
    apply: spec.apply,
    readCached: spec.readCached,
    subscribe: (listener) =>
      spec.store.subscribe((state, previous) => {
        if (spec.slice(state) !== spec.slice(previous) || spec.scope(state) !== spec.scope(previous)) listener()
      }),
  }
}

/** A stored JSON document of one hub, or `fallback` when it has none. */
async function cachedJson(base: string, serverId: string, fallback: unknown): Promise<unknown> {
  const raw = await AsyncStorage.getItem(scopedStorageKey(base, serverId))
  if (raw === null) return fallback
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed
  } catch {
    return fallback
  }
}

async function cachedCameraPrefs(serverId: string): Promise<AppCameraPrefs> {
  return parseCameraPrefs(await AsyncStorage.getItem(scopedStorageKey(CAMERA_PREFS_STORAGE_KEY, serverId)))
}

export function buildAccountSections(): readonly AccountSection[] {
  return [
    section({
      namespace: 'viewer.app',
      name: 'settings',
      store: useSettingsStore,
      slice: (s) => s.settings,
      scope: (s) => (s.hydrated ? s.accountServerId : null),
      read: (s) => pickSettingsLevel(s.settings, 'account'),
      apply: (v) => useSettingsStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(SETTINGS_ACCOUNT_STORAGE_KEY, id, {}),
    }),
    section({
      namespace: 'viewer.app',
      name: 'language',
      store: useLanguageStore,
      slice: (s) => s.preference,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.preference,
      apply: (v) => useLanguageStore.getState().setPreference(parseLanguagePreference(v)),
      readCached: async (id) =>
        parseLanguagePreference(await AsyncStorage.getItem(scopedStorageKey(LANGUAGE_STORAGE_KEY, id))),
    }),
    section({
      namespace: 'viewer.app',
      name: 'reelFilter',
      store: useReelFilterStore,
      slice: (s) => s.filter,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.filter,
      apply: (v) => useReelFilterStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(REEL_FILTER_STORAGE_KEY, id, REEL_DEFAULTS),
    }),
    section({
      namespace: 'viewer.app',
      name: 'reelHighlight',
      store: useReelHighlightStore,
      slice: (s) => s.highlight,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.highlight,
      apply: (v) => useReelHighlightStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(REEL_HIGHLIGHT_STORAGE_KEY, id, REEL_HIGHLIGHT_DEFAULTS),
    }),
    section({
      namespace: 'viewer.app',
      name: 'eventsView',
      store: useEventsFilterStore,
      slice: (s) => `${s.filter.showStationary}|${s.filter.showUnconfirmed}`,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => eventsViewPrefsOf(s.filter),
      apply: (v) => useEventsFilterStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(EVENTS_FILTER_STORAGE_KEY, id, eventsViewPrefsOf(EVENTS_DEFAULTS)),
    }),
    section({
      namespace: 'viewer.app',
      name: 'overlays',
      store: useOverlayConfigStore,
      slice: (s) => s.overlay,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.overlay,
      apply: (v) => useOverlayConfigStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(OVERLAY_CONFIG_STORAGE_KEY, id, OVERLAY_DEFAULTS),
    }),
    section({
      namespace: 'viewer.app',
      name: 'appPrefs',
      store: useAppPrefsStore,
      slice: (s) => s.prefs,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.prefs,
      apply: (v) => useAppPrefsStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(APP_PREFS_STORAGE_KEY, id, APP_PREFS_DEFAULTS),
    }),
    section({
      namespace: 'viewer.cameras',
      name: 'prefs',
      store: useCameraPrefsStore,
      slice: (s) => s.prefs,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => withRowChoices(s.prefs, {}),
      apply: (v) => useCameraPrefsStore.getState().applyAccount(v),
      readCached: async (id) => withRowChoices(await cachedCameraPrefs(id), {}),
    }),
    section({
      namespace: 'viewer.rows',
      name: 'choices',
      store: useCameraPrefsStore,
      slice: (s) => s.prefs,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => rowChoicesOf(s.prefs),
      apply: (v) => useCameraPrefsStore.getState().applyAccountRowChoices(v),
      readCached: async (id) => rowChoicesOf(await cachedCameraPrefs(id)),
    }),
    section({
      namespace: 'viewer.grids',
      name: 'grids',
      store: useGridStore,
      slice: (s) => s.grids,
      // The list holds every hub's grids; it is this hub's once it has loaded
      // and the hub is bound (the bind waits for the grids to be stamped).
      scope: (s) => (s.hydrated ? useServerScopeStore.getState().serverId : null),
      read: (s) => {
        const id = useServerScopeStore.getState().serverId
        return id === null ? [] : accountGridsOf(s.grids, id)
      },
      apply: (v) => {
        const id = useServerScopeStore.getState().serverId
        if (id !== null) useGridStore.getState().applyAccountGrids(id, v)
      },
      // Every hub's grids are in memory; a copied id that collides with
      // another hub's grid is suffixed on apply (`replaceServerGridsEntry`).
      readCached: async (id) => accountGridsOf(useGridStore.getState().grids, id),
    }),
    section({
      namespace: 'viewer.grids',
      name: 'wallSpans',
      store: useWallSpansStore,
      slice: (s) => s.doc,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.doc,
      apply: (v) => useWallSpansStore.getState().applyAccount(v),
      readCached: (id) => cachedJson(WALL_SPANS_STORAGE_KEY, id, WALL_SPANS_DEFAULTS),
    }),
    // The namespace value is the published `WidgetDesignList` `{ designs }`: this section IS its `designs`, kept LOSSLESS (read returns the hub value as received, undefined before any row). Only the widget designer edits it (`setDesigns`), replacing one entry and leaving the rest as received.
    section({
      namespace: WIDGETS_PREFERENCE_NAMESPACE,
      name: 'designs',
      store: useWidgetDesignsStore,
      slice: (s) => s.raw,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.raw,
      apply: (v) => useWidgetDesignsStore.getState().applyAccount(v),
      readCached: (id) => readCachedWidgetDesigns(id),
    }),
    // Lossless like the one above, in the app's own namespace (`system-widgets-store.ts` says why).
    section({
      namespace: SYSTEM_WIDGETS_NAMESPACE,
      name: 'designs',
      store: useSystemWidgetsStore,
      slice: (s) => s.raw,
      scope: (s) => (s.hydrated ? s.serverId : null),
      read: (s) => s.raw,
      apply: (v) => useSystemWidgetsStore.getState().applyAccount(v),
      readCached: (id) => readCachedSystemWidgets(id),
    }),
  ]
}
