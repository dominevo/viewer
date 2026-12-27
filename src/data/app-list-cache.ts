/**
 * The hub's last answer about its apps, kept per hub AND per person (planning#909), so the app list and an app whose
 * bundle is on the phone open at once, and offline.
 *
 * A HINT, never authority: `use-apps.ts` shows it only until the hub answers, and every answer replaces it, an empty
 * one included (an app the hub withdrew must not come back from here). A list whose person cannot be proven (a token
 * that names nobody) is neither written nor read.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

import { parseAppInfos, type AppInfo } from '../apps/app-catalog.js'
import { userIdOf } from '../auth/session-token.js'
import { log } from '../lib/logger.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { isRecord } from './cap-query.js'

export const APP_LIST_STORAGE_KEY = 'dominevo.v2.app-list'

/** Whose list it is: the hub, and the token of the session it was answered to. */
export interface AppListOwner {
  readonly serverId: string
  readonly token: string
}

const keyOf = (serverId: string): string => scopedStorageKey(APP_LIST_STORAGE_KEY, serverId)

/** Moves on every {@link forgetAppList}: a list asked for before it belongs to the previous person. */
let forgotten = 0

/** Read BEFORE asking the hub, and handed to {@link writeAppList} with the answer. */
export function appListTicket(): number {
  return forgotten
}

/** The stored list, or `null` when there is none for this person that can be read. */
export async function readAppList({ serverId, token }: AppListOwner): Promise<readonly AppInfo[] | null> {
  const userId = userIdOf(token)
  if (userId === null) return null
  try {
    const raw = await AsyncStorage.getItem(keyOf(serverId))
    if (raw === null) return null
    const stored: unknown = JSON.parse(raw)
    return isRecord(stored) && stored.userId === userId ? parseAppInfos(stored.apps) : null
  } catch (e) {
    log.warn('apps', 'the saved app list could not be read', { error: e instanceof Error ? e.message : String(e) })
    return null
  }
}

export async function writeAppList({ serverId, token }: AppListOwner, apps: readonly AppInfo[], ticket: number): Promise<void> {
  const userId = userIdOf(token)
  if (userId === null || ticket !== forgotten) return
  try {
    await AsyncStorage.setItem(keyOf(serverId), JSON.stringify({ userId, apps }))
  } catch (e) {
    log.warn('apps', 'the app list could not be saved', { error: e instanceof Error ? e.message : String(e) })
  }
}

/** The person this list was answered to is no longer signed in to the hub. */
export async function forgetAppList(serverId: string): Promise<void> {
  forgotten += 1
  await AsyncStorage.removeItem(keyOf(serverId))
}
