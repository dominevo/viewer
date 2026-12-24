/**
 * What this phone forgets when a person leaves a hub (planning#1317): the next one must not be registered under
 * their phone's name, report with their switches, or send where they have been.
 */
import { log } from '../lib/logger.js'
import { forgetDeliveryCount } from './delivery-log.js'
import { stopDelivery } from './delivery-sync.js'
import { clearPersonalDeviceSettings, readActiveHubPointer, usePersonalDeviceStore } from './settings-store.js'
import { forgetTrail } from './trail-store.js'

async function done(what: string, work: Promise<void>): Promise<boolean> {
  try {
    await work
    return true
  } catch (error: unknown) {
    log.warn('personal-device', 'sign-out: something of the last person could not be deleted', { what, error: error instanceof Error ? error.message : String(error) })
    return false
  }
}

/** The OS delivers for one hub, the one in use: leaving another one does not touch it. */
async function stopDeliveryFor(serverId: string, inUse: string | null): Promise<void> {
  const owner = inUse ?? (await readActiveHubPointer())
  if (owner === null || owner === serverId) await stopDelivery()
}

/**
 * Call it when a person LEAVES a hub on purpose: an explicit sign-out (of the active server or of another one), a
 * server removed from the app, another person signing in over a live session. Call it before the next session of that
 * hub is installed. Do NOT call it for a session that merely expired or that the hub refused: the same person comes
 * back, and the positions kept meanwhile are theirs.
 *
 * It stops the background delivery when it works for this hub, empties the native queue, and deletes the hub's unsent
 * positions, its delivery counts and its registration (name, id, every switch). A report in flight is safe: from the
 * moment of the call, before the promise resolves, nothing it does is written or sent any more, so the caller may but
 * need not await it. Never rejects; `false` = something could not be deleted (logged).
 */
export async function clearPersonalDeviceForSignOut(serverId: string): Promise<boolean> {
  const inUse = usePersonalDeviceStore.getState().serverId
  const results = await Promise.all([
    done('settings', clearPersonalDeviceSettings(serverId)),
    done('positions', forgetTrail(serverId)),
    done('delivery counts', forgetDeliveryCount(serverId)),
    done('background delivery', stopDeliveryFor(serverId, inUse)),
  ])
  return results.every(Boolean)
}
