/**
 * The account copies this device holds for one hub, when the session of the
 * person they belong to ends (planning#1558).
 *
 * The caches and the sync bookkeeping are per hub, not per person. Left alone,
 * the next person saw the previous one's grids and camera names, and his first
 * edit wrote that whole document into HIS account: the bookkeeping said it was
 * the version both sides had agreed on.
 *
 * A namespace that never reached a hub (one that keeps no account settings)
 * lives here alone: `synced` keeps it for its person, who may come back, and
 * `everything` drops it because somebody else is signing in. Nothing may be left
 * for him: a namespace his account has no row for is seeded from this device.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { WIDGETS_PREFERENCE_NAMESPACE } from '@dominevo/types/client'
import { rowChoicesOf, withRowChoices } from '../accessories/row-choices.js'
import { CAMERA_PREFS_STORAGE_KEY, parseCameraPrefs, resetCameraPrefsEntry, useCameraPrefsStore } from '../store/camera-prefs-store.js'
import { useGridStore } from '../store/grid-store.js'
import { scopedStorageKey, useServerScopeStore } from '../store/server-scope.js'
import { WIDGET_DESIGNS_STORAGE_KEY, useWidgetDesignsStore } from '../store/widget-designs-store.js'
import { SYSTEM_WIDGETS_NAMESPACE, SYSTEM_WIDGETS_STORAGE_KEY, useSystemWidgetsStore } from '../store/system-widgets-store.js'
import type { AccountNamespace } from './account-settings-port.js'
import { ACCOUNT_SYNC_META_KEY, parseAccountSyncMeta } from './account-settings-sync.js'
import { useAccountSyncStore } from './account-sync-store.js'
import { resetAppCopies, resetWallSpans } from './reset-app-copies.js'
import { syncBaseSeen } from './sync-base-seen.js'

/** What to drop: what the hub keeps too, or also the only copy there is. */
export type ForgetExtent = 'synced' | 'everything'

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

/** What stays of one hub's camera preferences: `viewer.cameras` and `viewer.rows` are two records over one document. */
interface CameraPrefsKept {
  readonly cameras: boolean
  readonly rows: boolean
}

async function forgetCameraPrefs(serverId: string, kept: CameraPrefsKept): Promise<void> {
  const key = scopedStorageKey(CAMERA_PREFS_STORAGE_KEY, serverId)
  const loaded = useCameraPrefsStore.getState().serverId === serverId
  const held = loaded ? useCameraPrefsStore.getState().prefs : parseCameraPrefs(await AsyncStorage.getItem(key))
  const rows = kept.rows ? rowChoicesOf(held) : {}
  const prefs = withRowChoices(kept.cameras ? held : resetCameraPrefsEntry(), rows)
  if (loaded) useCameraPrefsStore.setState({ prefs })
  if (kept.cameras || Object.keys(rows).length > 0) await AsyncStorage.setItem(key, JSON.stringify(prefs))
  else await AsyncStorage.removeItem(key)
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

async function forgetSystemWidgets(serverId: string): Promise<void> {
  if (useSystemWidgetsStore.getState().serverId === serverId) useSystemWidgetsStore.setState({ raw: undefined })
  await AsyncStorage.removeItem(scopedStorageKey(SYSTEM_WIDGETS_STORAGE_KEY, serverId))
}

/** A bookkeeping that says "never synced": the next sync takes what the hub has. */
const NEVER_SYNCED = '{}'

/** Remove the sync base; one that cannot be removed is emptied. Throws when neither works. */
async function forgetSyncBase(serverId: string, metaKey: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(metaKey)
    syncBaseSeen(serverId, null)
  } catch {
    await AsyncStorage.setItem(metaKey, NEVER_SYNCED)
    syncBaseSeen(serverId, NEVER_SYNCED)
  }
}

/**
 * The sync base goes BEFORE the copies. A base without its copies reads as the
 * person having deleted them, and the next sync would empty his account; copies
 * without a base are harmless, whenever this is cut short: his next sync takes
 * the hub's row, and the note that he left (`person-handover.ts`) has everything
 * cleared for anybody else.
 *
 * Throws with NOTHING cleared when the base can neither be removed nor emptied:
 * base and copies still agree, so no sync finds an edit in them.
 */
export async function forgetAccountCopies(serverId: string, extent: ForgetExtent): Promise<void> {
  // A running sync would read the emptied stores as edits and push them.
  if (useServerScopeStore.getState().serverId === serverId) useAccountSyncStore.getState().sync?.stop()
  const metaKey = scopedStorageKey(ACCOUNT_SYNC_META_KEY, serverId)
  // Read first: it says which copies the hub has too.
  const meta = parseAccountSyncMeta(await AsyncStorage.getItem(metaKey))
  await forgetSyncBase(serverId, metaKey)
  const goes = (ns: AccountNamespace): boolean => extent === 'everything' || meta[ns].revision !== null
  // Cameras before the app: the overlay document can be seeded from the camera preferences.
  const kept = { cameras: !goes('viewer.cameras'), rows: !goes('viewer.rows') }
  if (!kept.cameras || !kept.rows) await forgetCameraPrefs(serverId, kept)
  if (goes('viewer.app')) await resetAppCopies(serverId)
  if (goes('viewer.grids')) {
    await forgetGrids(serverId)
    await resetWallSpans(serverId)
  }
  if (goes(WIDGETS_PREFERENCE_NAMESPACE)) await forgetWidgetDesigns(serverId)
  if (goes(SYSTEM_WIDGETS_NAMESPACE)) await forgetSystemWidgets(serverId)
}
