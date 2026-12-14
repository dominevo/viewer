/**
 * useServerReachability — whether a SAVED server's hub answers, cached (planning#1223).
 *
 * One query per server, shared by the Settings list, the server page and anything else asking: `staleTime` keeps a
 * fresh answer for 30 s, so opening the menu or Settings does not probe again, and a stale one is probed when a
 * consumer mounts (the menu or Settings opening) and when the app returns to the foreground (`focusManager` follows
 * `AppState`, `app/query-focus.ts`). Until the first answer the state is `unknown`, never `unreachable`.
 */
import { useQuery } from '@tanstack/react-query'
import { useServer } from '../app/ServerProvider.js'
import { raceDeps } from './role-origin.js'
import { probeServerReachability, type ServerReachability } from './server-reachability.js'

export const SERVER_REACH_STALE_MS = 30_000

export function useServerReachability(serverId: string, enabled: boolean = true): { readonly reachability: ServerReachability; readonly refetch: () => void } {
  const { serverCandidates } = useServer()
  const query = useQuery<Exclude<ServerReachability, 'unknown'>>({
    queryKey: ['v2', 'server-reachability', serverId],
    enabled,
    retry: false,
    staleTime: SERVER_REACH_STALE_MS,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    queryFn: async () => probeServerReachability(await serverCandidates(serverId), raceDeps()),
  })
  return { reachability: query.data ?? 'unknown', refetch: () => void query.refetch() }
}
