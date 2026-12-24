/**
 * A sign-out that is not finished (planning#1317). Deleting can fail, and the OS can end the process in the middle:
 * the hub is therefore marked on disk as the deleting starts, and the mark goes only when everything is gone.
 * `settings-store.ts` finishes a marked hub before it reads that hub's settings, and without settings nobody reads a
 * trail. Other hubs do not wait: their read only sets the retry off.
 *
 * When the phone cannot store the mark either, only this process still knows: a restart then finds the old data.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { withQueryDeadline } from '../data/query-deadline.js'
import { log } from '../lib/logger.js'
import { scopedStorageKey } from '../store/server-scope.js'
import { forgetDeliveryCount } from './delivery-log.js'
import { stopDelivery } from './delivery-sync.js'
import { SETTINGS_STORAGE_KEY } from './settings.js'
import { forgetTrail } from './trail-store.js'

export const CLEAR_PENDING_STORAGE_KEY = 'dominevo.v2.personal-device.clear-pending'
/** One attempt, whatever hangs in it. A read joins the attempt under way, so this is also the most a read waits. */
const ATTEMPT_DEADLINE_MS = 20_000

interface PendingClear {
  readonly serverId: string
  /** The background delivery may still work for this hub. */
  readonly delivery: boolean
}

/** One deletion, already under way. */
export interface ClearPart {
  readonly what: string
  readonly work: Promise<void>
}

/** The hub the background delivery works for now, null = none. Rejects when the phone cannot say. */
export type ReadDeliveryOwner = () => Promise<string | null>

/** What this process knows is unfinished, also when the mark could not be stored. */
const unfinished = new Map<string, PendingClear>()
/** The attempt under way for each hub. */
const attempts = new Map<string, Promise<boolean>>()
/** One access to the list on disk at a time. */
let listTurns: Promise<unknown> = Promise.resolve()

function inListTurn<R>(run: () => Promise<R>): Promise<R> {
  const next = listTurns.then(run, run)
  listTurns = next.catch(() => undefined)
  return next
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function parseMark(raw: unknown): PendingClear | null {
  if (typeof raw !== 'object' || raw === null) return null
  const serverId: unknown = Reflect.get(raw, 'serverId')
  return typeof serverId === 'string' && serverId !== '' ? { serverId, delivery: Reflect.get(raw, 'delivery') === true } : null
}

function parseMarks(raw: string): readonly PendingClear[] {
  try {
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list.flatMap((entry: unknown) => parseMark(entry) ?? []) : []
  } catch {
    log.warn('personal-device', 'the list of unfinished sign-outs is damaged and starts empty')
    return []
  }
}

async function storedMarks(): Promise<readonly PendingClear[]> {
  const raw = await AsyncStorage.getItem(CLEAR_PENDING_STORAGE_KEY)
  return raw === null ? [] : parseMarks(raw)
}

/** Rejects when the disk cannot be read: that is not "nothing is pending". */
function readMarks(): Promise<readonly PendingClear[]> {
  return inListTurn(async () => [...(await storedMarks()).filter((mark) => !unfinished.has(mark.serverId)), ...unfinished.values()])
}

/** Makes the disk say of this hub what `unfinished` says when the turn comes; the others stay. */
function storeMark(serverId: string): Promise<void> {
  return inListTurn(async () => {
    const others = (await storedMarks()).filter((entry) => entry.serverId !== serverId)
    const mark = unfinished.get(serverId)
    const next = mark === undefined ? others : [...others, mark]
    if (next.length === 0) await AsyncStorage.removeItem(CLEAR_PENDING_STORAGE_KEY)
    else await AsyncStorage.setItem(CLEAR_PENDING_STORAGE_KEY, JSON.stringify(next))
  })
}

async function noteMark(serverId: string): Promise<void> {
  await storeMark(serverId).catch((error: unknown) =>
    log.warn('personal-device', 'the unfinished sign-out could not be noted: only this run of the app can finish it', { error: errorText(error) }),
  )
}

async function done({ what, work }: ClearPart): Promise<boolean> {
  try {
    await work
    return true
  } catch (error: unknown) {
    log.warn('personal-device', 'sign-out: something of the last person could not be deleted', { what, error: errorText(error) })
    return false
  }
}

async function run(mark: PendingClear, parts: readonly ClearPart[], owner: ReadDeliveryOwner): Promise<boolean> {
  const { serverId } = mark
  const deleting = Promise.all(parts.map(done))
  // Another hub's delivery is not this one's to stop, nor are the positions native code holds for it.
  const stillOurs = async (): Promise<boolean> => [null, serverId].includes(await owner())
  const stopping = mark.delivery ? done({ what: 'background delivery', work: stopDelivery(stillOurs) }) : Promise.resolve(true)
  await noteMark(serverId)
  const [deleted, stopped] = await Promise.all([deleting, stopping])
  const all = deleted.every(Boolean) && stopped
  // A newer sign-out of this hub set its own mark: that one decides.
  if (unfinished.get(serverId) !== mark) return all
  const rest: PendingClear = { serverId, delivery: !stopped }
  if (!all) {
    unfinished.set(serverId, rest)
    await noteMark(serverId)
    return false
  }
  unfinished.delete(serverId)
  try {
    await storeMark(serverId)
  } catch (error: unknown) {
    // Everything is gone, but nobody else's data may come under a mark: the next read clears once more.
    if (!unfinished.has(serverId)) unfinished.set(serverId, rest)
    log.warn('personal-device', 'a finished sign-out is still noted', { error: errorText(error) })
  }
  return true
}

function attempt(mark: PendingClear, parts: readonly ClearPart[], owner: ReadDeliveryOwner): Promise<boolean> {
  const { serverId } = mark
  unfinished.set(serverId, mark)
  const work = withQueryDeadline(run(mark, parts, owner), 'personalDevice.clear', ATTEMPT_DEADLINE_MS)
    .catch((error: unknown) => {
      log.warn('personal-device', 'a sign-out is not finished yet', { error: errorText(error) })
      return false
    })
    .finally(() => {
      if (attempts.get(serverId) === work) attempts.delete(serverId)
    })
  attempts.set(serverId, work)
  return work
}

/** Finish the deletions of a sign-out under its mark. `false` = something is left; the next read tries again. */
export function clearMarked(serverId: string, parts: readonly ClearPart[], owner: ReadDeliveryOwner): Promise<boolean> {
  return attempt({ serverId, delivery: true }, parts, owner)
}

function retry(mark: PendingClear, owner: ReadDeliveryOwner): void {
  const { serverId } = mark
  const parts: readonly ClearPart[] = [
    { what: 'settings', work: AsyncStorage.removeItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId)) },
    { what: 'positions', work: forgetTrail(serverId) },
    { what: 'delivery counts', work: forgetDeliveryCount(serverId) },
  ]
  void attempt(mark, parts, owner)
}

/**
 * Before the settings of `serverId` are read: sets every unfinished sign-out off again, waits for that of this hub
 * only, and answers whether nothing is left of it. Rejects when the phone cannot say which are unfinished.
 */
export async function finishPendingClear(serverId: string, owner: ReadDeliveryOwner): Promise<boolean> {
  if (!attempts.has(serverId)) {
    for (const mark of await readMarks()) if (!attempts.has(mark.serverId)) retry(mark, owner)
  }
  const mine = attempts.get(serverId)
  return mine === undefined || ((await mine) && !unfinished.has(serverId))
}
