/**
 * The app's side of `keepCallPass`.
 *
 * WAITS FOR the hub's `personalDeviceSelf.callPass` in the published types: a mutation with `{deviceId,
 * installationId, callId}`, the phone's device id at that hub (as for `answerCall`). Until then nothing is asked.
 * An http address also waits for a hub key kept in the app: none is, so no hub can prove itself there.
 */
import type { CallPassPort } from './call-pass.js'

export const callPassPort: CallPassPort = {
  ask: () => Promise.resolve({ status: 'not-supported' }),
}

/** The key the app keeps for a hub, as `proveHub` reads it. */
const keptHubKey = (_serverId: string | null): Promise<string | null> => Promise.resolve(null)

export async function hubProvedAt(address: string, serverId: string | null): Promise<boolean> {
  const key = await keptHubKey(serverId)
  if (key === null) return false
  const [{ proveHub }, { appProveHubDeps }] = await Promise.all([
    import('../connection/hub-proof/prove-hub.js'),
    import('../connection/hub-proof/app-deps.js'),
  ])
  return (await proveHub(address, key, appProveHubDeps)).proved
}
