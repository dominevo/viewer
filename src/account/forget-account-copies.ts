/**
 * The account copies this device holds for one hub, when the session of the
 * person they belong to ends (planning#1558).
 *
 * The caches and the sync bookkeeping are per hub, not per person. Left alone,
 * the next person saw the previous one's grids and camera names, and his first
 * edit wrote that whole document into HIS account: the bookkeeping said it was
 * the version both sides had agreed on.
 *
 * Only what the hub holds is dropped. A namespace that never reached a hub (one
 * that keeps no account settings) lives here alone and is kept. `viewer.app`
 * loses its bookkeeping but keeps its values, which are preferences: the next
 * person's own settings replace them on first contact.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WIDGETS_PREFERENCE_NAMESPACE } from '@dominevo/types/client'
import { CAMERA_PREFS_STORAGE_KEY, resetCameraPrefsEntry, useCameraPrefsStore } from '../store/camera-prefs-store.js'
import { useGridStore } from '../store/grid-store.js'
import { scopedStorageKey, useServerScopeStore } from '../store/server-scope.js'
import { WIDGET_DESIGNS_STORAGE_KEY, useWidgetDesignsStore } from '../store/widget-designs-store.js'
import { ACCOUNT_SYNC_META_KEY, parseAccountSyncMeta } from './account-settings-sync.js'
import { useAccountSyncStore } from './account-sync-store.js'

/** How long a session's end waits for the last edits to reach the hub. */
export const ACCOUNT_FLUSH_WAIT_MS = 2_000

/** Send the edits still waiting for their quiet period, while the session can
 *  still write. No call is made when nothing is waiting. */
export async function flushAccountEdits(): Promise<void> {
  const sync = useAccountSyncStore.getState().sync
  if (sync === null) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ACCOUNT_FLUSH_WAIT_MS)
  })
  try {
    await Promise.race([sync.flush(), timeout])
  } finally {
    clearTimeout(timer)
  }
}

async function forgetCameraPrefs(serverId: string): Promise<void> {
  if (useCameraPrefsStore.getState().serverId === serverId) {
    useCameraPrefsStore.setState({ prefs: resetCameraPrefsEntry() })
  }
  await AsyncStorage.removeItem(scopedStorageKey(CAMERA_PREFS_STORAGE_KEY, serverId))
}

async function forgetGrids(serverId: string): Promise<void> {
  // One list for every hub: it must be read before one hub's part is taken out.
  await useGridStore.getState().hydrate()
  useGridStore.getState().applyAccountGrids(serverId, [])
}

async function forgetWidgetDesigns(serverId: string): Promise<void> {
  if (useWidgetDesignsStore.getState().serverId === serverId) {
    useWidgetDesignsStore.setState({ raw: undefined })
  }
  await AsyncStorage.removeItem(scopedStorageKey(WIDGET_DESIGNS_STORAGE_KEY, serverId))
}

export async function forgetAccountCopies(serverId: string): Promise<void> {
  // FIRST: a running sync would read the emptied stores as edits and push them.
  if (useServerScopeStore.getState().serverId === serverId) useAccountSyncStore.getState().sync?.stop()
  const metaKey = scopedStorageKey(ACCOUNT_SYNC_META_KEY, serverId)
  const meta = parseAccountSyncMeta(await AsyncStorage.getItem(metaKey))
  if (meta['viewer.cameras'].revision !== null) await forgetCameraPrefs(serverId)
  if (meta['viewer.grids'].revision !== null) await forgetGrids(serverId)
  if (meta[WIDGETS_PREFERENCE_NAMESPACE].revision !== null) await forgetWidgetDesigns(serverId)
  await AsyncStorage.removeItem(metaKey)
}
