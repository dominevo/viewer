/**
 * Which stored sync base this page's memory goes with, per hub (planning#1558).
 *
 * The tabs of a browser share the stored bookkeeping, not the memory. A sync
 * that starts here on a base ANOTHER tab stored compares it with this tab's
 * older or emptied values, and sends the difference as this person's edits.
 *
 * So the page remembers the base it found when it loaded and each one it wrote
 * itself, and forgets it when it clears the hub's copies. A stored base that is
 * not that one came from another tab.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { scopedStorageKey } from '../store/server-scope.js'

/** The bookkeeping key of one hub (device level: it describes this install). */
export const ACCOUNT_SYNC_META_KEY = '@dominevo/v2/account-sync'

let seen: ReadonlyMap<string, string> = new Map()

/** `raw` = the bookkeeping as stored; `null` = none, or the copies it describes are gone. */
export function syncBaseSeen(serverId: string, raw: string | null): void {
  const others = [...seen].filter(([id]) => id !== serverId)
  seen = new Map(raw === null ? others : [...others, [serverId, raw]])
}

/** Page load: the stores read the copies that go with the base stored now. */
export async function noteStoredSyncBase(serverId: string): Promise<void> {
  syncBaseSeen(serverId, await AsyncStorage.getItem(scopedStorageKey(ACCOUNT_SYNC_META_KEY, serverId)))
}

/** Is a base stored that this page neither found nor wrote? No base is harmless:
 *  a sync without one takes what the hub has. */
export async function isSyncBaseFromAnotherTab(serverId: string): Promise<boolean> {
  const stored = await AsyncStorage.getItem(scopedStorageKey(ACCOUNT_SYNC_META_KEY, serverId))
  return stored !== null && stored !== seen.get(serverId)
}
