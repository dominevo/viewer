/**
 * kit-test-targets — `useKitTestTargets` (host API 18): the saved servers this phone is push-registered on, for the
 * Notifications app's test panel to offer as targets of `useKitSendTestPush` / `useKitSendTestCall` (`serverId`).
 *
 * Both lists already exist: the saved servers (`useServer`) and the per-hub push registrations the registration
 * runtime keeps. A server with no registration of this phone is not a target — the test would have nothing to reach.
 */
import { useEffect, useState } from 'react'

import { useServer } from '../app/ServerProvider.js'
import { log } from '../lib/logger.js'
import { registeredHubKeys, useRegistrationStatus } from '../notifications/registration/runtime.js'
import { useActiveServerId } from '../store/server-scope.js'

export interface KitTestTarget {
  /** Pass this as `serverId` to `useKitSendTestPush().send` / `useKitSendTestCall().send`. */
  readonly serverId: string
  /** The hub's own name when it set one, else the label this phone saved it under. */
  readonly name: string
  /** Whether it is the server the app is connected to now. */
  readonly active: boolean
}

export function targetsOf(servers: readonly { readonly id: string; readonly label: string; readonly name?: string }[], registered: readonly string[], activeId: string | null): readonly KitTestTarget[] {
  return servers
    .filter((server) => registered.includes(server.id))
    .map((server) => ({ serverId: server.id, name: server.name ?? server.label, active: server.id === activeId }))
}

export function useKitTestTargets(): readonly KitTestTarget[] {
  const { servers } = useServer()
  const activeId = useActiveServerId()
  // A registration made or revoked while the app runs moves the status of the hub it belongs to.
  const status = useRegistrationStatus()
  const [registered, setRegistered] = useState<readonly string[]>([])
  useEffect(() => {
    let live = true
    registeredHubKeys()
      .then((keys) => {
        if (live) setRegistered(keys)
      })
      .catch((error: unknown) => {
        log.warn('push', error instanceof Error ? error.message : String(error)) // i18n-ok: log detail
      })
    return () => {
      live = false
    }
  }, [servers, status])
  return targetsOf(servers, registered, activeId)
}
