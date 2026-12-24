/**
 * Back to the defaults for the `viewer.app` documents of one hub, and for the
 * wall tile sizes of `viewer.grids` (planning#1558).
 *
 * A namespace the next person's account has no row for is SEEDED from what this
 * device holds, so a preference left behind would be written into his account
 * as his. The device half of the settings (`settings-levels.ts`) is not here.
 *
 * Memory first, then the stored copy, and never through a store's own setter:
 * a store does not read again while the same hub stays bound, and its setter
 * would write the defaults back after the removal.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { APP_PREFS_DEFAULTS } from '../apps/app-prefs.js'
import { OVERLAY_DEFAULTS } from '../components/camera/overlay/overlay-config.js'
import { APP_PREFS_STORAGE_KEY, useAppPrefsStore } from '../store/app-prefs-store.js'
import {
  DEFAULTS as EVENTS_DEFAULTS,
  EVENTS_FILTER_STORAGE_KEY,
  eventsViewPrefsOf,
  useEventsFilterStore,
} from '../store/events-filter-store.js'
import { LANGUAGE_DEFAULT, LANGUAGE_STORAGE_KEY, useLanguageStore } from '../store/language-store.js'
import { OVERLAY_CONFIG_STORAGE_KEY, useOverlayConfigStore } from '../store/overlay-config-store.js'
import { REEL_DEFAULTS, REEL_FILTER_STORAGE_KEY, useReelFilterStore } from '../store/reel-filter-store.js'
import { REEL_HIGHLIGHT_DEFAULTS } from '../store/reel-highlight.js'
import { REEL_HIGHLIGHT_STORAGE_KEY, useReelHighlightStore } from '../store/reel-highlight-store.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { SETTINGS_ACCOUNT_STORAGE_KEY, parseSettingsHalves, useSettingsStore } from '../store/settings-store.js'
import { WALL_SPANS_DEFAULTS, WALL_SPANS_STORAGE_KEY, useWallSpansStore } from '../store/wall-spans-store.js'

interface AccountCopy {
  readonly key: string
  /** The hub the value in memory belongs to. */
  readonly boundTo: () => string | null
  readonly resetMemory: () => void
}

const APP_COPIES: readonly AccountCopy[] = [
  {
    key: SETTINGS_ACCOUNT_STORAGE_KEY,
    boundTo: () => useSettingsStore.getState().accountServerId,
    resetMemory: () => useSettingsStore.setState((s) => ({ settings: parseSettingsHalves(s.settings, null) })),
  },
  {
    key: LANGUAGE_STORAGE_KEY,
    boundTo: () => useLanguageStore.getState().serverId,
    resetMemory: () => useLanguageStore.setState({ preference: LANGUAGE_DEFAULT }),
  },
  {
    key: REEL_FILTER_STORAGE_KEY,
    boundTo: () => useReelFilterStore.getState().serverId,
    resetMemory: () => useReelFilterStore.setState({ filter: REEL_DEFAULTS }),
  },
  {
    key: REEL_HIGHLIGHT_STORAGE_KEY,
    boundTo: () => useReelHighlightStore.getState().serverId,
    resetMemory: () => useReelHighlightStore.setState({ highlight: REEL_HIGHLIGHT_DEFAULTS }),
  },
  {
    key: EVENTS_FILTER_STORAGE_KEY,
    boundTo: () => useEventsFilterStore.getState().serverId,
    resetMemory: () =>
      useEventsFilterStore.setState((s) => ({ filter: { ...s.filter, ...eventsViewPrefsOf(EVENTS_DEFAULTS) } })),
  },
  {
    key: OVERLAY_CONFIG_STORAGE_KEY,
    boundTo: () => useOverlayConfigStore.getState().serverId,
    resetMemory: () => useOverlayConfigStore.setState({ overlay: OVERLAY_DEFAULTS }),
  },
  {
    key: APP_PREFS_STORAGE_KEY,
    boundTo: () => useAppPrefsStore.getState().serverId,
    resetMemory: () => useAppPrefsStore.setState({ prefs: APP_PREFS_DEFAULTS }),
  },
]

const WALL_SPANS_COPY: AccountCopy = {
  key: WALL_SPANS_STORAGE_KEY,
  boundTo: () => useWallSpansStore.getState().serverId,
  resetMemory: () => useWallSpansStore.setState({ doc: WALL_SPANS_DEFAULTS }),
}

async function reset(serverId: string, copies: readonly AccountCopy[]): Promise<void> {
  for (const copy of copies) if (copy.boundTo() === serverId) copy.resetMemory()
  await Promise.all(copies.map((copy) => AsyncStorage.removeItem(scopedStorageKey(copy.key, serverId))))
}

/** Every section of `viewer.app`. */
export async function resetAppCopies(serverId: string): Promise<void> {
  await reset(serverId, APP_COPIES)
}

/** The tile sizes of the derived walls (`viewer.grids`, beside the grids). */
export async function resetWallSpans(serverId: string): Promise<void> {
  await reset(serverId, [WALL_SPANS_COPY])
}
