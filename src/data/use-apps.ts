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
 * The hub writes the names in the language it is asked in, so the list is asked again when the app changes language, and
 * the copies are kept per language (planning#1688). The language is NOT in the key of the hub's list: the apps are the same
 * ones, and a list that went away meanwhile would close the app on screen. The hub may put the language of the person's
 * profile before the one asked for: with two different ones the names are shown and kept, but not as either language's.
 *
 * Both lists are kept as the hub gave them, betas included: which build of an app this install follows is decided here,
 * from the settings of the phone (`build-choice.ts`), so the switch works offline too.
 */
import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Platform } from 'react-native'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'

import { useServer } from '../app/ServerProvider.js'
import { useUpdateTrack } from '../app/update-track-native.js'
import { sessionDiscriminator } from '../app/session-key.js'
import { catalogOf, filterAppsByDevice, filterAppsByFeature, parseAppInfos, type AppCatalog, type AppInfo } from '../apps/app-catalog.js'
import { offerBuilds, waitsForTrack } from '../apps/build-choice.js'
import { useConnection } from '../connection/ConnectionProvider.js'
import { hubLanguage, languageBase } from '../connection/hub-language.js'
import type { SystemController } from '../connection/system-controller.js'
import { useWalkieSupport } from '../intercom/use-intercom.js'
import { log } from '../lib/logger.js'
import { missingModules } from '../plugins/binary-modules.js'
import { HOST_API } from '../plugins/host-registry.js'
import { useDeviceSettingsStore } from '../store/device-settings-store.js'
import { useLanguageStore } from '../store/language-store.js'
import { appListTicket, readAppList, writeAppList, type AppListOwner } from './app-list-cache.js'
import { capQuery } from './cap-query.js'
import { fetchProfileLanguage, useGrantedFeatures } from './use-me.js'

/** The list moves with addon installs, not by the second. */
const APPS_STALE_MS = 60_000

/** Every key of the hub's list. */
export const APPS_QUERY_SCOPE = ['v2', 'apps'] as const

export function appsQueryKey(serverUrl: string | null, token: string | null): readonly unknown[] {
  return [...APPS_QUERY_SCOPE, serverUrl, sessionDiscriminator(token)]
}

/** Every saved list of one person on one hub; a language after it is the list in that language. */
function savedAppsScope(serverId: string | null, token: string | null): readonly unknown[] {
  return ['v2', 'apps-saved', serverId, sessionDiscriminator(token)]
}

/** The list this person already has on screen, in whatever language: nothing when the app has just started. */
function shownSavedApps(queryClient: QueryClient, scope: readonly unknown[]): readonly AppInfo[] | null {
  const lists = queryClient.getQueriesData<readonly AppInfo[] | null>({ queryKey: scope })
  return lists.map(([, apps]) => apps).find((apps) => apps !== undefined && apps !== null) ?? null
}

/** English is what the hub answers in when it is not told a language. */
const UNTOLD_LANGUAGE = 'en'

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

/** The hub's list, and the language it was asked in. */
interface AskedApps {
  readonly apps: readonly AppInfo[]
  readonly askedIn: string
  /** The language the names are in; `null` when that is not certain. */
  readonly writtenIn: string | null
}

async function askApps(controller: SystemController): Promise<AskedApps> {
  const system = controller.getSystem()
  if (!system) throw new Error('not connected')
  const askedIn = hubLanguage() ?? UNTOLD_LANGUAGE
  try {
    const client = controller.requestClient()
    if (client === null) throw new Error('not connected')
    try {
      // With another language in the profile, which of the two the hub wrote in depends on the hub.
      const profile = fetchProfileLanguage(client.trpcClient).then((chosen) => (chosen === null || chosen === askedIn ? askedIn : null), () => null)
      const [apps, writtenIn] = await Promise.all([fetchAppInfos(client.trpcClient), profile])
      return { apps, askedIn, writtenIn }
    } finally {
      client.close()
    }
  } catch (e) {
    log.warn('apps', 'the app list could not be asked on its own: asked over the socket', { error: e instanceof Error ? e.message : String(e) })
    // The socket speaks the language it was opened in, which nobody kept.
    return { apps: await fetchAppInfos(system.trpcClient), askedIn, writtenIn: null }
  }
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
  const { i18n } = useTranslation()
  const language = languageBase(i18n.language) ?? UNTOLD_LANGUAGE
  const serverId = server?.id ?? null
  // Before the person's own choice is read the app speaks the language of the phone: that is not the list to show.
  const languageRead = useLanguageStore((s) => s.hydrated && s.serverId === serverId)
  const savedScope = savedAppsScope(serverId, sessionToken)
  const owner: AppListOwner | null = Platform.OS === 'web' || serverId === null || sessionToken === null ? null : { serverId, token: sessionToken }
  const { data: savedApps = null } = useQuery({
    queryKey: [...savedScope, language],
    enabled: owner !== null && languageRead,
    staleTime: Number.POSITIVE_INFINITY,
    // Read from the phone: it must answer with no network at all.
    networkMode: 'always',
    // No list in a language just picked: what is on screen stays, so the open app is not closed under the person.
    placeholderData: () => shownSavedApps(queryClient, savedScope) ?? undefined,
    queryFn: async () => (owner === null ? null : ((await readAppList(owner, language)) ?? shownSavedApps(queryClient, savedScope))),
  })
  const query = useQuery({
    queryKey: appsQueryKey(server?.serverUrl ?? null, sessionToken),
    enabled: state === 'connected',
    staleTime: APPS_STALE_MS,
    queryFn: async () => {
      const ticket = appListTicket()
      const answer = await askApps(controller)
      if (owner !== null) {
        // The copies in memory too: an app the hub withdrew must not come back when this answer is dropped.
        queryClient.removeQueries({ queryKey: savedScope, type: 'inactive' })
        queryClient.setQueryData([...savedScope, answer.askedIn], answer.apps)
        void writeAppList(owner, answer.writtenIn, answer.apps, ticket)
      }
      return answer
    },
  })
  const { status, dataUpdatedAt, refetch } = query
  const data = query.data?.apps
  const askedIn = query.data?.askedIn
  // The names on screen are in the language the hub was asked in. An answer that was under way when the language changed
  // counts as well, hence `dataUpdatedAt`; every reader of the list asks, and they share one request.
  useEffect(() => {
    if (state === 'connected' && askedIn !== undefined && askedIn !== language) void refetch({ cancelRefetch: false })
  }, [state, askedIn, language, dataUpdatedAt, refetch])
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
