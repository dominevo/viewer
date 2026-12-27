/**
 * The apps the shell may offer: `apps.listApps` (D1096).
 *
 * The hub filters by the caller's role, so the shell asks once per session and
 * draws exactly what came back. A read that FAILED throws, so the query is in
 * error and the catalog is `unknown` — never an empty list that would claim "no
 * app is offered" (D315). A hub without the `apps` capability answers `null`,
 * which is likewise unreadable, not empty.
 *
 * On a phone the last answer is kept (`app-list-cache.ts`) and shown until the hub answers, marked `saved`: what
 * concludes from an ABSENT app must ask `hubAnswer` (planning#909). A browser loads its page from the hub: no copy.
 *
 * Both lists are kept as the hub gave them, betas included: which build of an app this install follows is decided here,
 * from the settings of the phone (`build-choice.ts`), so the switch works offline too.
 */
import { useMemo } from 'react'
import { Platform } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { useServer } from '../app/ServerProvider.js'
import { useUpdateTrack } from '../app/update-track-native.js'
import { sessionDiscriminator } from '../app/session-key.js'
import { catalogOf, filterAppsByDevice, filterAppsByFeature, parseAppInfos, type AppCatalog, type AppInfo } from '../apps/app-catalog.js'
import { offerBuilds, waitsForTrack } from '../apps/build-choice.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { useWalkieSupport } from '../intercom/use-intercom.js'
import { missingModules } from '../plugins/binary-modules.js'
import { HOST_API } from '../plugins/host-registry.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { appListTicket, readAppList, writeAppList, type AppListOwner } from './app-list-cache.js'
import { capQuery } from './cap-query.js'
import { useGrantedFeatures } from './use-me.js'

/** The list moves with addon installs, not by the second. */
const APPS_STALE_MS = 60_000

/** Every key of the hub's list. */
export const APPS_QUERY_SCOPE = ['v2', 'apps'] as const

export function appsQueryKey(serverUrl: string | null, token: string | null): readonly unknown[] {
  return [...APPS_QUERY_SCOPE, serverUrl, sessionDiscriminator(token)]
}

function savedAppsQueryKey(serverId: string | null, token: string | null): readonly unknown[] {
  return ['v2', 'apps-saved', serverId, sessionDiscriminator(token)]
}

const PENDING: AppCatalog = { status: 'pending' }

type AppsTrpc = Record<string, unknown>

/** The hub's list, read now. Throws when it cannot be read. */
export async function fetchAppInfos(trpcClient: unknown): Promise<readonly AppInfo[]> {
  // Documented boundary: the tRPC proxy is walked by path (see cap-query.ts).
  const raw: unknown = await capQuery(trpcClient as AppsTrpc, 'apps', 'listApps', {}, { rethrow: true })
  const apps = parseAppInfos(raw)
  if (apps === null) throw new Error('apps.listApps unreadable')
  return apps
}

export interface AppCatalogHandle {
  readonly catalog: AppCatalog
  readonly refetch: () => void
}

export function useAppCatalog(): AppCatalogHandle {
  const { controller, state } = useConnection()
  const { server, sessionToken } = useServer()
  const granted = useGrantedFeatures()
  const walkie = useWalkieSupport() === 'supported'
  const beta = useUpdateTrack().track === 'beta'
  const settingsRead = useDeviceSettingsStore((s) => s.hydrated)
  const queryClient = useQueryClient()
  const serverId = server?.id ?? null
  const owner: AppListOwner | null = Platform.OS === 'web' || serverId === null || sessionToken === null ? null : { serverId, token: sessionToken }
  const { data: savedApps = null } = useQuery({
    queryKey: savedAppsQueryKey(serverId, sessionToken),
    enabled: owner !== null,
    staleTime: Number.POSITIVE_INFINITY,
    // Read from the phone: it must answer with no network at all.
    networkMode: 'always',
    queryFn: () => (owner === null ? null : readAppList(owner)),
  })
  const query = useQuery({
    queryKey: appsQueryKey(server?.serverUrl ?? null, sessionToken),
    enabled: state === 'connected',
    staleTime: APPS_STALE_MS,
    queryFn: async () => {
      const system = controller.getSystem()
      if (!system) throw new Error('not connected')
      const ticket = appListTicket()
      const apps = await fetchAppInfos(system.trpcClient)
      if (owner !== null) {
        // The copy in memory too: an app the hub withdrew must not come back when this answer is dropped.
        queryClient.setQueryData(savedAppsQueryKey(serverId, sessionToken), apps)
        void writeAppList(owner, apps, ticket)
      }
      return apps
    },
  })
  const { status, data, refetch } = query
  // Not connected yet is pending (no answer), not a failure.
  const answer = state === 'connected' || status !== 'pending' ? status : 'pending'
  // Keyed on the ANSWER, never on the connection state: the list is parsed into new objects, and a
  // socket that closes for the background and reopens would hand every reader a new entry for the
  // same app. The plugin frame reloaded its bundle on each of those (planning#1531).
  const catalog = useMemo(() => {
    const hub = catalogOf({ status: answer, data })
    const shown: AppCatalog = hub.status === 'answered' || savedApps === null ? hub : { status: 'answered', apps: savedApps, saved: hub.status }
    // Without the settings an app could be taken for its other build, or for absent.
    if (Platform.OS !== 'web' && !settingsRead && waitsForTrack(shown)) return PENDING
    const chosen = offerBuilds(shown, { beta, platform: Platform.OS, hostApi: HOST_API, missingModules })
    const offered = filterAppsByDevice(filterAppsByFeature(chosen, granted), { walkie })
    // A saved list with nothing in it proves nothing: "no apps" is the hub's to say.
    return offered.status === 'answered' && offered.saved !== undefined && offered.apps.length === 0 ? hub : offered
  }, [answer, data, savedApps, granted, walkie, beta, settingsRead])
  return { catalog, refetch: () => void refetch() }
}
