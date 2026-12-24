/**
 * A sign-out that is not finished (planning#1317). Deleting can fail, and the OS can end the process in the middle:
 * the hub is therefore marked on disk as the deleting starts, and the mark goes only when everything is gone.
 * `settings-store.ts` finishes what is marked before it reads any settings, and without settings nobody reads a trail.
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
/** The next person's settings wait for a sign-out: native code that never answers must not hold them for good. */
const STOP_DEADLINE_MS = 20_000

interface PendingClear {
  readonly serverId: string
  /** The background delivery worked for this hub and is still to be stopped. */
  readonly delivery: boolean
}

/** One deletion, already under way. */
export interface ClearPart {
  readonly what: string
  readonly work: Promise<void>
}

/** What this process knows is unfinished, also when the mark could not be stored. */
const unfinished = new Map<string, PendingClear>()
/** One clear at a time: a mark is never taken away under a sign-out that has just set it. */
let turns: Promise<unknown> = Promise.resolve()

function inTurn<R>(run: () => Promise<R>): Promise<R> {
  const next = turns.then(run, run)
  turns = next.catch(() => undefined)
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

/** Rejects when the disk cannot be read: that is not "nothing is pending". */
async function readMarks(): Promise<readonly PendingClear[]> {
  const raw = await AsyncStorage.getItem(CLEAR_PENDING_STORAGE_KEY)
  const stored = raw === null ? [] : parseMarks(raw)
  return [...stored.filter((mark) => !unfinished.has(mark.serverId)), ...unfinished.values()]
}

/** Stores the mark of one hub, or takes it away (`null`); the others stay. */
async function writeMark(serverId: string, mark: PendingClear | null): Promise<void> {
  const others = (await readMarks()).filter((entry) => entry.serverId !== serverId)
  const next = mark === null ? others : [...others, mark]
  if (next.length === 0) await AsyncStorage.removeItem(CLEAR_PENDING_STORAGE_KEY)
  else await AsyncStorage.setItem(CLEAR_PENDING_STORAGE_KEY, JSON.stringify(next))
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

async function clear(mark: PendingClear, deleted: Promise<boolean>): Promise<boolean> {
  const { serverId } = mark
  unfinished.set(serverId, mark)
  const stopped = mark.delivery
    ? done({ what: 'background delivery', work: withQueryDeadline(stopDelivery(), 'personalDevice.stopDelivery', STOP_DEADLINE_MS) })
    : Promise.resolve(true)
  await writeMark(serverId, mark).catch((error: unknown) =>
    log.warn('personal-device', 'the unfinished sign-out could not be noted: only this run of the app can finish it', { error: errorText(error) }),
  )
  const allDeleted = await deleted
  const deliveryStopped = await stopped
  if (!allDeleted || !deliveryStopped) return false
  try {
    await writeMark(serverId, null)
    unfinished.delete(serverId)
  } catch (error: unknown) {
    // Everything is gone; the next read clears once more, before anybody else's data is there.
    log.warn('personal-device', 'a finished sign-out is still noted', { error: errorText(error) })
  }
  return true
}

async function allDone(parts: readonly ClearPart[]): Promise<boolean> {
  return (await Promise.all(parts.map(done))).every(Boolean)
}

/** Finish the deletions of a sign-out under its mark. `false` = something is left; the next read tries again. */
export function clearMarked(serverId: string, ownsDelivery: Promise<boolean>, parts: readonly ClearPart[]): Promise<boolean> {
  // Watched from now on: a deletion may fail before its turn comes.
  const deleted = allDone(parts)
  return inTurn(async () => clear({ serverId, delivery: await ownsDelivery }, deleted))
}

/** Tries every unfinished sign-out again; the hubs that still are. Rejects when the phone cannot say which there are. */
export function finishPendingClears(): Promise<ReadonlySet<string>> {
  return inTurn(async () => {
    const left = new Set<string>()
    for (const mark of await readMarks()) {
      const { serverId } = mark
      const parts: readonly ClearPart[] = [
        { what: 'settings', work: AsyncStorage.removeItem(scopedStorageKey(SETTINGS_STORAGE_KEY, serverId)) },
        { what: 'positions', work: forgetTrail(serverId) },
        { what: 'delivery counts', work: forgetDeliveryCount(serverId) },
      ]
      await clear(mark, allDone(parts))
      if (unfinished.has(serverId)) left.add(serverId)
      else log.info('personal-device', 'an unfinished sign-out is finished', { serverId })
    }
    return left
  })
}
