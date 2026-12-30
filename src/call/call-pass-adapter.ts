/**
 * The app's side of `keepCallPass`.
 *
 * WAITS FOR the hub's `personalDeviceSelf.callPass` in the published types: until then a hub cannot give a pass. No hub
 * key is kept in the app yet either, so no hub can prove itself at an http address.
 */
import type { CallPassPort, HubProofWord } from './call-pass.js'

export const callPassPort: CallPassPort = {
  // TODO(planning#1756): mutate personalDeviceSelf.callPass {deviceId, installationId, callId} and map it to CallPassAnswer.
  ask: () => Promise.resolve({ status: 'not-supported' }),
}

/** The key the app keeps for a hub, as `proveHub` reads it. */
const keptHubKey = (_serverId: string | null): Promise<string | null> => Promise.resolve(null)

export async function hubProofAt(address: string, serverId: string | null): Promise<HubProofWord> {
  const key = await keptHubKey(serverId)
  if (key === null) return 'no-key'
  const [{ proveHub }, { appProveHubDeps }] = await Promise.all([
    import('../connection/hub-proof/prove-hub.js'),
    import('../connection/hub-proof/app-deps.js'),
  ])
  return (await proveHub(address, key, appProveHubDeps)).proved ? 'proved' : 'failed'
}
