import { getBoundHubClient, getBoundHubServerId, personalDeviceIdAtHub, personalInstallationId } from '../notifications/registration/runtime.js'
import { log } from '../lib/logger.js'
import type { RingReplyPorts } from './ring-reply.js'

/** The ports `replyToRing` uses in the app: the connected hub's client, this phone's registration at that hub. */
export function ringReplyPorts(): RingReplyPorts {
  return {
    // Only the hub the app is connected to can be asked; until the switch finished there is none yet.
    client: (serverId) => (serverId === null || getBoundHubServerId() === serverId ? getBoundHubClient() : null),
    deviceIdFor: personalDeviceIdAtHub,
    installationId: personalInstallationId,
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    warn: (message, detail) => log.warn('ring', message, detail),
  }
}
