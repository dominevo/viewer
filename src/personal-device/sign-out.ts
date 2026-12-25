/**
 * What this phone forgets when a person leaves a hub (planning#1317): the next one must not be registered under
 * their phone's name, report with their switches, or send where they have been.
 */
import { forgetDeliveryCount } from './delivery-log.js'
import { directReports } from './direct-hub.js'
import { clearMarked } from './pending-clear.js'
import { clearPersonalDeviceSettings } from './settings-store.js'
import { forgetProvenAddresses } from './proven-address.js'
import { forgetTrail } from './trail-store.js'
import { trailUploads } from './trail-upload.js'

/**
 * Call it when a person LEAVES a hub on purpose: an explicit sign-out (of the active server or of another one), a
 * server removed from the app, another person signing in over a live session. Call it before the next session of that
 * hub is installed. Do NOT call it for a session that merely expired or that the hub refused: the same person comes
 * back, and the positions kept meanwhile are theirs.
 *
 * It stops the background delivery and empties the native queue, unless another hub took the delivery over
 * (`delivery-owner.ts`), ends the upload iOS still has for the hub, and deletes the hub's unsent positions, its delivery
 * counts, the addresses it answered at, and its registration (name, id, every switch). A report in flight is safe: from the moment of the call, before the promise resolves, nothing it does
 * is written or sent any more (a request of the closed app is ended and its answer not heard), so the caller may but need not await it. Never rejects; `false` =
 * something could not be deleted (logged). It is then tried again before the next read of this hub's personal-device
 * settings, also after a restart (`pending-clear.ts`).
 */
export async function clearPersonalDeviceForSignOut(serverId: string): Promise<boolean> {
  directReports.stop(serverId)
  return clearMarked(serverId, [
    { what: 'settings', work: clearPersonalDeviceSettings(serverId) },
    { what: 'positions', work: forgetTrail(serverId) },
    { what: 'upload', work: trailUploads.cancel(serverId) },
    { what: 'proven addresses', work: forgetProvenAddresses(serverId) },
    { what: 'delivery counts', work: forgetDeliveryCount(serverId) },
  ])
}
