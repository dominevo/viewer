// i18n-ok-file: diagnostic messages for the log, never shown
/**
 * The apps' files at a change of person (planning#1665): somebody else's go when a person signs in on a hub, the hub's
 * go when it is removed, and a sign-out touches none. No step here throws or holds a sign-in: one that takes longer than
 * `KIT_FILES_WAIT_MS` goes on by itself.
 *
 * What could not be deleted is tried again. For a hub that is still here the folders say it themselves, at the next
 * start or sign-in (`kit-files-keeper.ts`). A removed hub has neither, so it leaves a note, read at every start.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { userIdOf } from '../auth/session-token.js'
import { log } from '../lib/logger.js'
import { kitFilesDisk } from '../plugins/kit-files-disk.js'
import { dropHubFiles, keepFilesOnlyOf } from '../plugins/kit-files-keeper.js'
import { scopedStorageKey } from '../store/server-scope.js'

const HUB_FILES_LEFT_STORAGE_KEY = 'dominevo.v2.kit-files-left'
const NOTE_PREFIX = scopedStorageKey(HUB_FILES_LEFT_STORAGE_KEY, '')

/** How long a sign-in or a removal waits for the disk. */
export const KIT_FILES_WAIT_MS = 2_000

async function attempt(what: string, step: () => Promise<void>): Promise<void> {
  try {
    await step()
  } catch (err) {
    log.warn('server-store', 'Could not settle the files of the apps', { what, message: err instanceof Error ? err.message : String(err) })
  }
}

async function noLongerThanTheWait(work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const bound = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, KIT_FILES_WAIT_MS)
  })
  try {
    await Promise.race([work, bound])
  } finally {
    clearTimeout(timer)
  }
}

const hasFiles = (): boolean => kitFilesDisk().fs !== null

/** `token` is signed in to the hub: only his files stay. A token that names nobody proves nobody else's either. */
export async function keepFilesOfPerson(serverId: string, token: string): Promise<void> {
  if (!hasFiles()) return
  const userId = userIdOf(token)
  if (userId === null) {
    log.warn('server-store', 'The files of the apps stay: the session names nobody')
    return
  }
  const work = attempt('files of who left', async () => {
    await keepFilesOnlyOf(kitFilesDisk(), serverId, userId)
    // Saved again and settled by name: a note of its earlier removal must not outlive this.
    await AsyncStorage.removeItem(`${NOTE_PREFIX}${serverId}`)
  })
  await noLongerThanTheWait(work)
}

/** Before the hub is forgotten: an app that dies half way finds the note at the next start. */
export async function noteHubFilesLeaving(serverId: string): Promise<void> {
  if (hasFiles()) await attempt('note of a removed hub', () => AsyncStorage.setItem(`${NOTE_PREFIX}${serverId}`, '1'))
}

async function dropNotedHub(serverId: string): Promise<void> {
  await dropHubFiles(kitFilesDisk(), serverId)
  await AsyncStorage.removeItem(`${NOTE_PREFIX}${serverId}`)
}

/** The hub is removed: the files of everybody who used it here go. */
export async function forgetHubFiles(serverId: string): Promise<void> {
  if (hasFiles()) await noLongerThanTheWait(attempt('files of a removed hub', () => dropNotedHub(serverId)))
}

/** At a start: the removed hubs whose files are still here. One that is saved again belongs to whoever signs in there. */
export async function retryHubFiles(savedIds: readonly string[]): Promise<void> {
  if (!hasFiles()) return
  await attempt('files left behind', async () => {
    const noted = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(NOTE_PREFIX)).map((key) => key.slice(NOTE_PREFIX.length))
    for (const serverId of noted) {
      // Asked now: he may have signed in there since the list was read.
      if (savedIds.includes(serverId) || typeof kitFilesDisk().holders.of(serverId) === 'string') continue
      await attempt('files of a removed hub', () => dropNotedHub(serverId))
    }
  })
}
