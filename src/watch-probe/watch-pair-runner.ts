/**
 * The one place the phone's pairing is wired to the live connection (planning#1242): the automatic bridge and the
 * "Pair again" row both end up here. This phone's own session mints the grant, the watch redeems it for its own
 * credential, and the watch's word comes back through `pairingEvents`.
 */
import { capMutateOrThrow, isCapClient } from '../data/cap-query.js'
import { log } from '../lib/logger.js'
import { listOwnDevices } from '../personal-device/registration.js'
import { registrationDeps } from '../personal-device/runtime.js'
import type { SystemController } from '../connection/system-controller.js'
import { createPairingEvents, hubAddresses, parseCreatedPairing, runWatchPairing, type PairingStatus } from './watch-pairing.js'
import { WATCH_PROBE_SCOPE } from './watch-probe-model.js'

/** Fed by the bridge's subscription to what the watch sends; read by the pairing that waits for its outcome. */
export const pairingEvents = createPairingEvents()

/** The origins this hub is reached at, the connected one first. */
export function currentHubBases(controller: SystemController): string[] {
  return hubAddresses([controller.getSystem()?.serverUrl, ...controller.getCandidates()])
}

/** One pairing against the connected hub. Always resolves; the grant is never logged. */
export async function pairWatchOnce(controller: SystemController, hubKey: string): Promise<PairingStatus> {
  const system = controller.getSystem()
  const client: unknown = system?.trpcClient
  if (system === null || system === undefined || !isCapClient(client)) return { kind: 'failed', reason: 'no-hub' }
  const kit = await import('dominevo-push-kit')
  return runWatchPairing({
    hubs: () => currentHubBases(controller),
    hubKey,
    identity: async () => {
      const deps = registrationDeps()
      if (deps === null) return null
      const own = await listOwnDevices(deps)
      return own.kind === 'devices' && own.current !== null
        ? { deviceId: own.current.deviceId, installationId: own.current.installationId }
        : null
    },
    create: async (input) => {
      const created = parseCreatedPairing(await capMutateOrThrow(client, 'personalDeviceApp', 'createWatchPairing', input))
      if (created === null) throw new Error('unexpected pairing answer') // i18n-ok: log detail, never shown
      return created
    },
    cancel: async (pairingId) => {
      await capMutateOrThrow(client, 'personalDeviceApp', 'cancelWatchPairing', { pairingId })
    },
    send: (handover) => kit.sendWatchPairing({ ...handover, name: 'Apple Watch' }), // i18n-ok: the device name the hub lists
    awaitEvent: pairingEvents.wait,
    now: Date.now,
    warn: (message) => log.warn(WATCH_PROBE_SCOPE, message),
  })
}
