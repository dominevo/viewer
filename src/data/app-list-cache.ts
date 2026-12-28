/**
 * The hub's last answers about its apps, kept per hub AND per person (planning#909), so the app list and an app whose
 * bundle is on the phone open at once, and offline. One list per language: the hub writes the names in one (planning#1688).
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

type LanguageLists = Readonly<Record<string, readonly AppInfo[]>>

interface StoredAppLists {
  readonly lists: LanguageLists
  /** A list saved before languages were kept: which one its names are in is not known. */
  readonly unnamed: readonly AppInfo[] | null
}

const NOTHING: StoredAppLists = { lists: {}, unnamed: null }

function parseStored(raw: string | null, userId: string): StoredAppLists {
  if (raw === null) return NOTHING
  const stored: unknown = JSON.parse(raw)
  if (!isRecord(stored) || stored.userId !== userId) return NOTHING
  const lists = Object.entries(isRecord(stored.lists) ? stored.lists : {}).flatMap(([language, list]) => {
    const apps = parseAppInfos(list)
    return apps === null ? [] : [[language, apps] as const]
  })
  return { lists: Object.fromEntries(lists), unnamed: parseAppInfos(stored.apps) }
}

/**
 * The stored list in `language`, or `null` when there is none for this person that can be read. One saved before languages
 * were kept is given in any language: names that may be of another one, once, rather than a launcher with nothing in it.
 */
export async function readAppList({ serverId, token }: AppListOwner, language: string): Promise<readonly AppInfo[] | null> {
  const userId = userIdOf(token)
  if (userId === null) return null
  try {
    const { lists, unnamed } = parseStored(await AsyncStorage.getItem(keyOf(serverId)), userId)
    return lists[language] ?? unnamed
  } catch (e) {
    log.warn('apps', 'the saved app list could not be read', { error: e instanceof Error ? e.message : String(e) })
    return null
  }
}

/** The document after this answer: an app the hub withdrew leaves the lists of the other languages too. */
function withAnswer(stored: StoredAppLists, language: string | null, apps: readonly AppInfo[]): StoredAppLists {
  const idOf = (info: AppInfo): string => `${info.addonId}|${info.app.id}`
  const held = new Set(apps.map(idOf))
  const still = (list: readonly AppInfo[]): readonly AppInfo[] => list.filter((info) => held.has(idOf(info)))
  const lists: LanguageLists = Object.fromEntries(Object.entries(stored.lists).map(([of, list]) => [of, still(list)]))
  if (language !== null) return { lists: { ...lists, [language]: apps }, unnamed: null }
  return { lists, unnamed: stored.unnamed === null ? null : still(stored.unnamed) }
}

async function store({ serverId, token }: AppListOwner, language: string | null, apps: readonly AppInfo[], ticket: number): Promise<void> {
  const userId = userIdOf(token)
  if (userId === null || ticket !== forgotten) return
  try {
    const raw = await AsyncStorage.getItem(keyOf(serverId)).catch(() => null)
    let stored = NOTHING
    try {
      stored = parseStored(raw, userId)
    } catch {
      // Not a document of ours: this answer replaces it.
    }
    // Forgotten while the document was read.
    if (ticket !== forgotten) return
    const { lists, unnamed } = withAnswer(stored, language, apps)
    await AsyncStorage.setItem(keyOf(serverId), JSON.stringify({ userId, lists, ...(unnamed === null ? {} : { apps: unnamed }) }))
  } catch (e) {
    log.warn('apps', 'the app list could not be saved', { error: e instanceof Error ? e.message : String(e) })
  }
}

/** Each write reads the document first, so they go one after the other. */
let writing: Promise<void> = Promise.resolve()

/** `language`: the one the names are in; `null` when that is not certain, and then no list is named after it. */
export function writeAppList(owner: AppListOwner, language: string | null, apps: readonly AppInfo[], ticket: number): Promise<void> {
  writing = writing.then(() => store(owner, language, apps, ticket))
  return writing
}

/** The person this list was answered to is no longer signed in to the hub. */
export async function forgetAppList(serverId: string): Promise<void> {
  forgotten += 1
  await AsyncStorage.removeItem(keyOf(serverId))
}
