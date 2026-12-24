/**
 * What this phone forgets when a person leaves a hub (planning#1317): the next one must not be registered under
 * their phone's name, report with their switches, or send where they have been.
 */
import { forgetDeliveryCount } from './delivery-log.js'
import { clearMarked } from './pending-clear.js'
import { clearPersonalDeviceSettings, readDeliveryOwner } from './settings-store.js'
import { forgetTrail } from './trail-store.js'

/**
 * Call it when a person LEAVES a hub on purpose: an explicit sign-out (of the active server or of another one), a
 * server removed from the app, another person signing in over a live session. Call it before the next session of that
 * hub is installed. Do NOT call it for a session that merely expired or that the hub refused: the same person comes
 * back, and the positions kept meanwhile are theirs.
 *
 * It stops the background delivery when it works for this hub, empties the native queue, and deletes the hub's unsent
 * positions, its delivery counts and its registration (name, id, every switch). A report in flight is safe: from the
 * moment of the call, before the promise resolves, nothing it does is written or sent any more, so the caller may but
 * need not await it. Never rejects; `false` = something could not be deleted (logged). It is then tried again before
 * the next read of this hub's personal-device settings, also after a restart (`pending-clear.ts`).
 */
export async function clearPersonalDeviceForSignOut(serverId: string): Promise<boolean> {
  return clearMarked(
    serverId,
    [
      { what: 'settings', work: clearPersonalDeviceSettings(serverId) },
      { what: 'positions', work: forgetTrail(serverId) },
      { what: 'delivery counts', work: forgetDeliveryCount(serverId) },
    ],
    readDeliveryOwner,
  )
}
