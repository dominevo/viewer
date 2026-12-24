/**
 * use-role-origin — the elected hub address for a role's data plane (`role-origin.ts`).
 *
 * Elected once per connection EPOCH (every transition to `connected` — a resume, a network
 * change reconnect, a route move), never pinned across them. Until the election answers, and
 * whenever it fails, it is the connected hub. The media screens (`use-media-urls`) and the plugin
 * kit (`useKitMediaOrigin`) both read it, so one policy decides.
 */
import { useCallback, useEffect, useState } from 'react'
import { Platform } from 'react-native'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useThumbAuth } from '../data/use-thumb-auth.js'
import { snapshotPageOrigin } from '../data/snapshot-image-auth.js'
import { raceCandidates } from './candidate-probe.js'
import { useConnection } from './ConnectionProvider.js'
import { currentPageProtocol } from './endpoint-discovery.js'
import { fetchRoleEndpoints, raceDeps, resolveRoleOrigin } from './role-origin.js'
import { mayCarryHubCredential } from './trusted-origins.js'

export interface RoleOriginState {
  /** The connected hub's address (`null` before there is one); the fallback for every failure. */
  readonly serverUrl: string | null
  /** The address to use now: the election's winner, else the connected hub. */
  readonly origin: string | null
  /** The election answered (or there is nothing to elect): `origin` will not change on its own. */
  readonly settled: boolean
  /** The elected address did not serve: fall back to the connected hub for this epoch. */
  readonly reportFailure: () => void
}

export function useRoleOrigin(roleId: string, queryKey: readonly unknown[] = ['v2', 'role-origin', roleId]): RoleOriginState {
  const { serverUrl } = useThumbAuth()
  const { controller, state } = useConnection()
  const connected = state === 'connected'

  // One epoch per arrival at `connected`: the network the origin was elected on is not the one after a reconnect.
  const [epoch, setEpoch] = useState(0)
  useEffect(() => {
    if (connected) setEpoch((e) => e + 1)
  }, [connected])

  const [failedOrigin, setFailedOrigin] = useState<string | null>(null)
  useEffect(() => setFailedOrigin(null), [epoch])

  const elect = useQuery({
    queryKey: [...queryKey, serverUrl, epoch],
    enabled: connected && epoch > 0 && serverUrl !== null,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<string> => {
      const system = controller.getSystem()
      const client = system === null || system === undefined ? null : (system.trpcClient as Record<string, unknown>)
      const origin = await resolveRoleOrigin(roleId, serverUrl ?? '', {
        fetchRole: (id) => fetchRoleEndpoints(client, id),
        race: (urls, timeoutMs) => raceCandidates(urls, timeoutMs, raceDeps()),
        pageProtocol: currentPageProtocol(),
        webPageOrigin: Platform.OS === 'web' ? snapshotPageOrigin() : null,
      })
      return origin.url
    },
  })

  // An answer is used only while the sign-in may follow it. A cached answer can outlive the
  // elections it was written with (a sign-out forgets them): it is then the connected hub, and
  // the election runs again.
  const answer = elect.data
  const stale = answer !== undefined && !mayCarryHubCredential(serverUrl, answer)
  const refetch = elect.refetch
  // The elections are not React state, and the new election may answer the SAME address (no
  // query change, so no render): count it, so the address is judged again once it is trusted.
  const [, setReelected] = useState(0)
  useEffect(() => {
    if (!stale || !connected || serverUrl === null) return
    let live = true
    void refetch().then(() => {
      if (live) setReelected((n) => n + 1)
    })
    return () => {
      live = false
    }
  }, [stale, answer, connected, serverUrl, refetch])
  const elected = answer !== undefined && !stale ? answer : serverUrl
  const origin = failedOrigin !== null && failedOrigin === elected ? serverUrl : elected
  const settled = serverUrl === null || !connected || (epoch > 0 && elect.data !== undefined)
  const reportFailure = useCallback(() => {
    if (origin !== null && origin !== serverUrl) setFailedOrigin(origin)
  }, [origin, serverUrl])
  return { serverUrl, origin, settled, reportFailure }
}
