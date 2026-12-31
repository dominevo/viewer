/**
 * The one session renewer of this app (planning#1317).
 *
 * The screens and the position reports of a closed app both renew sessions, and only one of the two has React around
 * it. The renewer's single flight, its memory of a rotation the keychain refused to store and its sign-out marks work
 * only when everybody uses the same one: the hub ends a session whose rotated-out refresh token comes back.
 */
import { createBackgroundRenewer, type BackgroundRenewer } from '../auth/background-renewal.js'
import { REFUSAL_PROBE_TIMEOUT_MS } from '../auth/guard-refusal.js'
import { createSessionRenewer, type SessionRenewer } from '../auth/session-renewer.js'
import { ServerStore } from '../connection/server-store.js'
import { identityProbeDeps, probeIdentity } from '../connection/server-reachability.js'
import { noteDeviceRefreshAnswer } from '../device-cert/device-sign-in.js'
import { asyncKvStore } from './kv-async-storage.js'
import { secureKvStore } from './kv-secure-storage.js'
import type { RefusedServers } from './refused-server.js'

const vault = new ServerStore(asyncKvStore, { secrets: secureKvStore })

const renewer: SessionRenewer = createSessionRenewer({
  vault,
  // A refusal signs out only when the refusing address proves to be the hub (a stale address may belong to another device).
  verifyHub: async (serverUrl) => (await probeIdentity(serverUrl, REFUSAL_PROBE_TIMEOUT_MS, identityProbeDeps())) !== null,
  // A refresh bound to a device certificate feeds the revocation counter (D855).
  onDeviceAnswer: (serverId, serverUrl, answer) => noteDeviceRefreshAnswer(serverId, serverUrl, answer),
})

export function sharedSessionRenewer(): SessionRenewer {
  return renewer
}

let refused: Promise<RefusedServers> | null = null
/** Loaded on the first refusal: it reaches what a person holds on this phone, which a closed app's report does not. */
const refusedServers = (): Promise<RefusedServers> =>
  (refused ??= import('./refused-server.js').then((m) => m.createRefusedServers({ store: vault, renewer })))

/** The hub refused to renew a saved server's session: see `refused-server.ts`. */
export const settleRefusedServer = async (serverId: string): Promise<void> => (await refusedServers()).settle(serverId)

/** For specs: a new run of the app. */
export const forgetRefusedServers = async (): Promise<void> => (await refusedServers()).forgetAll()

/** For work with no screen: see `auth/background-renewal.ts` for what its answers may not do. */
export const renewSessionInBackground: BackgroundRenewer = createBackgroundRenewer({
  renewer,
  vault,
  onRefused: (serverId) => void settleRefusedServer(serverId),
})

/** The same for a sign-out under way, which ends the session itself: a refusal there reopens nothing. */
export const renewSessionForSignOut: BackgroundRenewer = createBackgroundRenewer({ renewer, vault })
