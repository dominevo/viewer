/**
 * The hub the background delivery was last STARTED for, on disk (planning#1317). The OS keeps delivering across
 * restarts and native code does not know for whom, so neither the hub on screen nor the one loaded last can say it.
 *
 * Written before the native start, and changed only by the next hub's takeover or by a stop that worked
 * (`delivery-sync.ts`). So "another hub owns it" means that the takeover happened.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { log } from '../lib/logger.js'

export const DELIVERY_OWNER_STORAGE_KEY = 'dominevo.v2.personal-device.delivery-owner'

export interface DeliveryOwner {
  /** null = nobody: the last delivery was stopped, or the record is damaged. */
  readonly serverId: string | null
  /** When it became theirs, ms epoch: a position taken before that is somebody else's. */
  readonly since: number
}

function parseOwner(raw: string): DeliveryOwner {
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value === 'object' && value !== null) {
      const serverId: unknown = Reflect.get(value, 'serverId')
      const since: unknown = Reflect.get(value, 'since')
      if (typeof serverId === 'string' && serverId !== '' && typeof since === 'number') return { serverId, since }
    }
  } catch {
    // Damaged: the same as nobody.
  }
  return { serverId: null, since: 0 }
}

/** null = never written: a delivery that runs was started by a build without this record. Rejects when unreadable. */
export async function readDeliveryOwner(): Promise<DeliveryOwner | null> {
  const raw = await AsyncStorage.getItem(DELIVERY_OWNER_STORAGE_KEY)
  return raw === null ? null : parseOwner(raw)
}

/** One change at a time: correcting the time must not write over a takeover. Only the disk is waited for. */
let changes: Promise<unknown> = Promise.resolve()

function inOrder<R>(run: () => Promise<R>): Promise<R> {
  const next = changes.then(run, run)
  changes = next.catch(() => undefined)
  return next
}

function store(owner: DeliveryOwner): Promise<void> {
  return AsyncStorage.setItem(DELIVERY_OWNER_STORAGE_KEY, JSON.stringify(owner))
}

export function writeDeliveryOwner(owner: DeliveryOwner): Promise<void> {
  return inOrder(() => store(owner))
}

/**
 * From when on the positions the OS delivers belong to `serverId`; Infinity = none do. Rejects when unreadable.
 *
 * A time still to come was noted while the phone's clock was ahead. When it really was is not known, so it becomes
 * now: the positions of before may be somebody else's.
 */
export function deliveredSince(serverId: string): Promise<number> {
  return inOrder(async () => {
    const owner = await readDeliveryOwner()
    if (owner === null) return 0
    if (owner.serverId !== serverId) return Infinity
    const now = Date.now()
    if (owner.since <= now) return owner.since
    log.info('personal-device', 'the delivery was noted as started in the future: corrected to now')
    await store({ serverId, since: now })
    return now
  })
}
