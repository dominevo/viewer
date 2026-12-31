/**
 * The app's side of `keepCallPass`.
 *
 * No hub key is kept in the app yet, so no hub can prove itself at an http address.
 */
import type { CallPassPort, HubProofWord } from './call-pass.js'
import { askCallPass } from './call-pass-ask.js'
import { ringReplyPorts } from './ring-reply-ports.js'

export const callPassPort: CallPassPort = {
  ask: (input) => {
    const { client, deviceIdFor, installationId } = ringReplyPorts()
    return askCallPass(input, { client, deviceIdFor, installationId })
  },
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
