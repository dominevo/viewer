/**
 * The hub's own version, from `system.getVersion`. An older hub omits the field: that is
 * `null` — shown as unknown, never an error (planning#1220). Absent until the connection answers.
 */
import { useQuery } from '@tanstack/react-query'

import { useServer } from '../app/ServerProvider.js'
import { sessionDiscriminator } from '../app/session-key.js'
import { hubVersionOf } from '../apps/app-versions.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { capQueryUntyped } from './cap-query.js'

const HUB_VERSION_STALE_MS = 5 * 60_000

export function useHubVersion(): string | null {
  const { controller, state } = useConnection()
  const { server, sessionToken } = useServer()
  const { data } = useQuery({
    queryKey: ['v2', 'hub-version', server?.serverUrl ?? null, sessionDiscriminator(sessionToken)],
    enabled: state === 'connected',
    staleTime: HUB_VERSION_STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      // Documented boundary: `system.getVersion` is not in the pinned @dominevo/types yet, so the
      // untyped call answers `unknown` and `hubVersionOf` parses it (non-admins may call it).
      return hubVersionOf(await capQueryUntyped(system.trpcClient as unknown as Record<string, unknown>, 'system', 'getVersion', {}, { rethrow: true }))
    },
  })
  return data ?? null
}
