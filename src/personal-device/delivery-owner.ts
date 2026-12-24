/**
 * The hub the background delivery was last STARTED for, on disk (planning#1317). The OS keeps delivering across
 * restarts and native code does not know for whom, so neither the hub on screen nor the one loaded last can say it.
 *
 * Written before the native start, and changed only by the next hub's takeover or by a stop that worked
 * (`delivery-sync.ts`). So "another hub owns it" means that the takeover happened.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'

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

export async function writeDeliveryOwner(owner: DeliveryOwner): Promise<void> {
  await AsyncStorage.setItem(DELIVERY_OWNER_STORAGE_KEY, JSON.stringify(owner))
}

/** From when on the positions the OS delivers belong to `serverId`; Infinity = none do. Rejects when unreadable. */
export async function deliveredSince(serverId: string): Promise<number> {
  const owner = await readDeliveryOwner()
  if (owner === null) return 0
  return owner.serverId === serverId ? owner.since : Infinity
}
