import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect } from 'react'
import { Platform } from 'react-native'
import { useCameraFavouritesStore } from '../store/camera-favourites-store.js'
import { useCameraPrefsStore } from '../store/camera-prefs-store.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { onWatchPaired } from './watch-paired-signal.js'
import { createWatchFavouritesSync, localNamesOf, MAX_APPLIED, sameNames } from './watch-favourites-sync.js'

/** The handled watch edit ids, per hub (declared in `storage-levels.ts`). */
export const WATCH_APPLIED_STORAGE_KEY = 'dominevo.watch-favourites-applied.v1'

/** Ids from stored JSON; anything unreadable is none. */
export function parseAppliedIds(raw: string | null): readonly string[] {
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v): v is string => typeof v === 'string' && v !== '').slice(-MAX_APPLIED)
  } catch {
    return []
  }
}

async function loadApplied(hub: string): Promise<readonly string[]> {
  return parseAppliedIds(await AsyncStorage.getItem(scopedStorageKey(WATCH_APPLIED_STORAGE_KEY, hub)).catch(() => null))
}

function saveApplied(hub: string, applied: readonly string[]): void {
  void AsyncStorage.setItem(scopedStorageKey(WATCH_APPLIED_STORAGE_KEY, hub), JSON.stringify(applied)).catch(() => {})
}

/**
 * Keeps the Apple Watch's favourites and the phone's one list (planning#1242 S2). Mounted once in the authenticated
 * shell: the watch's edits arrive whenever the phone app runs, so this must not wait for a settings sheet. iOS only;
 * where the native kit is absent every call does nothing.
 *
 * Order matters: the subscription comes BEFORE the session is activated (the native side holds an edit until JS
 * observes, and flushes it on subscribe), and what arrives before the store is read waits for it.
 */
export function useWatchFavouritesSync(): void {
  useEffect(() => {
    if (Platform.OS !== 'ios') return undefined
    let cancelled = false
    let unsubscribeResults: (() => void) | undefined
    let unsubscribeStore: (() => void) | undefined
    let unsubscribePrefs: (() => void) | undefined
    let unsubscribePaired: (() => void) | undefined
    void import('dominevo-push-kit').then(async (kit) => {
      if (cancelled || !kit.isWatchProbeAvailable) return
      const sync = createWatchFavouritesSync({
        ids: () => useCameraFavouritesStore.getState().ids,
        hub: () => useCameraFavouritesStore.getState().serverId,
        names: () => localNamesOf(useCameraPrefsStore.getState().prefs.byId),
        setMember: (deviceId, on) => useCameraFavouritesStore.getState().setMember(deviceId, on),
        order: () => useCameraPrefsStore.getState().prefs.order,
        send: (ids, applied, hub, names, order) => kit.sendWatchFavourites(ids, applied, hub, names, order),
        loadApplied,
        saveApplied,
      })
      const hydrated = Promise.all([useCameraFavouritesStore.getState().hydrate(), useCameraPrefsStore.getState().hydrate()])
      unsubscribeResults = kit.subscribeWatchProbeResults((body) => void hydrated.then(() => sync.receive(body)))
      await kit.activateWatchProbe()
      await hydrated
      if (cancelled) return
      unsubscribeStore = useCameraFavouritesStore.subscribe((state, previous) => {
        if (state.ids !== previous.ids || state.serverId !== previous.serverId) void sync.push()
      })
      // A rename or a new arrangement resends the list; any other camera pref change sends nothing.
      unsubscribePrefs = useCameraPrefsStore.subscribe((state, previous) => {
        const renamed =
          state.prefs.byId !== previous.prefs.byId && !sameNames(localNamesOf(state.prefs.byId), localNamesOf(previous.prefs.byId))
        if (renamed || state.prefs.order !== previous.prefs.order) void sync.push()
      })
      void sync.push()
      unsubscribePaired = onWatchPaired(() => void sync.push())
    })
    return () => {
      cancelled = true
      unsubscribeResults?.()
      unsubscribeStore?.()
      unsubscribePrefs?.()
      unsubscribePaired?.()
    }
  }, [])
}
