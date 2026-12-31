import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { QueryClientProvider, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Platform } from 'react-native'
import { ServerStore, signInWrite, type ServerConfig, type SessionCredentials } from '../connection/server-store.js'
import {
  listServerSessions,
  switchToServer,
  type SavedServer,
  type SwitchOutcome,
} from '../connection/server-switch.js'
import { clearElectedOrigins } from '../connection/trusted-origins.js'
import { secureKvStore } from './kv-secure-storage.js'
import { identityProbeDeps, verifyServerCandidates } from '../connection/server-reachability.js'
import { renewAcrossCandidates } from '../auth/renew-across-candidates.js'
import { log } from '../lib/logger.js'
import { servesThisPage, signOutBrowser } from '../auth/browser-sign-out.js'
import {
  endpointsToCandidates,
  isIpv6Url,
  type DiscoveredEndpoint,
} from '../connection/endpoint-discovery.js'
import type { ProfileAddressVerdict } from '../connection/profile-address.js'
import { markBoot } from '../connection/boot-timeline.js'
import { asyncKvStore } from './kv-async-storage.js'
import { isJwtExpired } from '../auth/session-token.js'
import { flushAccountEdits } from '../account/forget-account-copies.js'
import { createQueryClient } from './query-client.js'
import {
  arrivalOf,
  forgetPerson,
  holdsUnsettledCopies,
  notePersonLeaving,
  personSignedOut,
  settleArrival,
  finishSignOuts,
  settleNobody,
  settlePerson,
} from './person-handover.js'
import { forgetHubConsent, retryHubConsent } from './person-consent.js'
import { forgetHubFiles, noteHubFilesLeaving, retryHubFiles } from './person-files.js'
import { isSyncBaseFromAnotherTab } from '../account/sync-base-seen.js'
import { startAgainForOtherTabsPerson } from './person-from-other-tab.js'
import { forgetPersonalDevice, stopPositionReports } from './personal-device-handover.js'
import { useMemoryOwner } from './use-memory-owner.js'
import { usePersonClient } from './use-person-client.js'
import { freshenStoredSession, planStoredSession } from '../auth/freshen-session.js'
import { useAppStore } from '../apps/app-store.js'
import { discardPendingDeepLink } from '../navigation/pending-deep-link.js'
import { logoutFromHub, logoutWithin, type LogoutOutcome } from '../auth/hub-logout.js'
import type { RenewOutcome } from '../auth/refresh-session.js'
import type { SessionRenewer } from '../auth/session-renewer.js'
import { PER_SESSION_QUERY_PREFIXES, sessionIdentity } from './session-key.js'
import { customServerName, fetchServerName } from '../connection/server-name.js'
import { useSessionNotice } from '../auth/session-notice-store.js'
import { renewSessionForSignOut, settleRefusedServer, sharedSessionRenewer } from './shared-renewer.js'
import { useSessionRenewal, type AttachSystem, type RenewReason } from './use-session-renewal.js'
import { unpairWatchHub } from '../watch-probe/watch-unpair.js'
import { revokePushForRemovedHub } from '../notifications/registration/runtime.js'
import { reopenWithCertificate } from './certificate-reopen.js'
import { allowCalls, beginLeaving, endLeaving, forgetCalls, settleSignedOutCalls, silenceCalls } from './person-data.js'
import { beginSignOut } from './signing-out.js'
import { deviceTargetsFor, forgetDeviceForServer } from '../device-cert/device-sign-in.js'
import { deviceCertDeps } from '../device-cert/deps.js'
import { setAutoLogin } from '../device-cert/device-session.js'
import { switchToCertificateSession, type SwitchOutcome as CertSwitchOutcome } from '../device-cert/switch-session.js'

/** How long a plain sign-out waits for the hub to end the session before it
 *  signs out locally anyway — a hub that cannot be reached must never keep
 *  the operator signed in. */
const LOGOUT_WAIT_MS = 5_000

/** One saved server's session as a page about it reads it. */
export interface ServerSession {
  readonly token: string
  /** Addresses to reach it at, the saved one and the cached endpoints (`endpointsToCandidates`). */
  readonly candidates: readonly string[]
}

export interface SaveOptions {
  /** A null refresh token leaves a held one alone (the cookie exchange, which never issues one). */
  readonly keepRefresh?: true
}

export interface ServerContextValue {
  /**
   * Which person the app is showing: moves whenever another one (or nobody) is
   * signed in, never on a renewal. The connected subtree is keyed by it, so no
   * screen or query observer of the previous person outlives him.
   */
  readonly personEpoch: number
  /** True until the persisted active server + token have been loaded. */
  readonly loading: boolean
  readonly server: ServerConfig | null
  /** The LIVE access token: renewed in place (D812, about hourly with 2 h
   *  tokens). Read it for a Bearer header; never key a cache on it. */
  readonly token: string | null
  /** The token this session was INSTALLED with — sign-in, switch, cold start.
   *  Unchanged by a silent renewal, so what is keyed on the session (the
   *  transport, per-session caches, a loaded embed) is not rebuilt hourly. */
  readonly sessionToken: string | null
  /** The previous person's account copies could not be cleared: nothing here may
   *  be synced with this session's account. Decided when a session is installed,
   *  which is also when a later clear can have succeeded. */
  readonly accountUnsettled: boolean
  /** Hub connection endpoints last probed for the active server (LAN, public,
   *  loopback). Drives the Settings "Network" list; updated on every probe. */
  readonly endpoints: readonly DiscoveredEndpoint[]
  /** STABLE-for-the-session candidate base URLs seeded into the connection (from
   *  the last session's persisted endpoints + `serverUrl`). Does NOT change when
   *  `endpoints` is re-probed mid-session — the live controller grows its own set
   *  internally — so the transport is not torn down on every probe. */
  readonly initialCandidates: readonly string[]
  /** Operator-forced route for this hub (`null` = automatic race). Seeded
   *  once per server session so changing it via the controller does not
   *  rebuild the transport. */
  readonly initialPinnedRouteUrl: string | null
  /** Persist a pin for the next cold launch. Does not rebuild the transport. */
  readonly persistPinnedRouteUrl: (url: string | null) => Promise<void>
  /** Persist + display freshly-probed endpoints. Passed to the SystemController. */
  readonly onEndpointsDiscovered: (endpoints: readonly DiscoveredEndpoint[]) => void
  /** Persist what the hub's announcement says about the active profile's own
   *  address: adopt its new public address, or flag the profile as dead. */
  readonly onProfileAddress: (verdict: ProfileAddressVerdict) => void
  /** Every saved server, with whether it holds a usable token. */
  readonly servers: readonly SavedServer[]
  /** Persist a server as active and store ITS session, then refresh local
   *  state. A sign-in is another person unless the tokens PROVE it is the same
   *  user, or it only exchanged a token (`keepRefresh`) and nothing says it is
   *  not: what the previous one was answered, and left on this hub, is dropped. */
  save: (server: ServerConfig, session: SessionCredentials, options?: SaveOptions) => Promise<void>
  /** Make another saved server active with its own token — no restart, no
   *  sign-out. `needs-login` when that server holds no usable token. */
  switchServer: (serverId: string) => Promise<SwitchOutcome>
  /** Forget a saved server and its token, ending its session on the hub
   *  (best effort). Removing the active one signs out. */
  removeServer: (serverId: string) => Promise<void>
  /**
   * User-initiated sign-out of the ACTIVE server: ends the session on the hub
   * (`auth.logout`), clears its tokens AND, on hub-served web, the shared hub
   * session cookie (single logout). Every other server keeps its own token;
   * the known-server list stays intact.
   *
   * A plain sign-out always signs out here, whatever the hub said.
   * `everywhere` ends every session of the user, and signs out here ONLY when
   * the hub did — `unsupported` / `failed` leave this device signed in, so the
   * screen can say the other devices were not signed out.
   */
  signOut: (options?: { readonly everywhere?: boolean }) => Promise<LogoutOutcome>
  /**
   * The saved session of ANY saved server, renewed when its access token has expired, for the settings page of a
   * server that is not the active one. `null` = that server holds no usable session. Never changes what is stored
   * when the hub merely cannot be reached.
   */
  serverSession: (serverId: string, opts?: { readonly renew?: boolean }) => Promise<ServerSession | null>
  /** The addresses a saved server is reachable at (the saved one first among its cached endpoints); `[]` when unknown. */
  serverCandidates: (serverId: string) => Promise<readonly string[]>
  /**
   * Sign out of ONE saved server (planning#1118): ends its session on the hub (best effort), drops its tokens and
   * keeps the server saved. The active server goes through `signOut`; any other keeps being what it was.
   */
  signOutServer: (serverId: string, options?: { readonly everywhere?: boolean }) => Promise<LogoutOutcome>
  /**
   * After a pairing: open a session with the new certificate, install it, and
   * only then end the current one on the hub. `kept` = the old session is
   * untouched (the certificate sign-in did not happen).
   */
  switchToCertificateSession: () => Promise<CertSwitchOutcome>
  /** Renew the active session now — see `use-session-renewal.ts`. */
  renewSession: (reason: RenewReason) => Promise<RenewOutcome>
  /** The connection lends its live System, so a renewal can update it in place. */
  attachSystem: AttachSystem
  /** The live access token (see `SystemControllerConfig.getLiveToken`). */
  getLiveToken: () => string | null
  /** Stable; renews for the SDK's pre-handshake refresh. */
  refreshCredential: () => Promise<void>
  /** Last URL the operator typed/used — login-screen prefill. */
  readonly lastServerUrl: string | null
  /** Remember a sign-in ATTEMPT's URL (call on tap, before any redirect). */
  rememberServerUrl: (url: string) => Promise<void>
  /** Hub addresses carried over from the old desktop viewer, offered by the login screen. */
  readonly migratedHubUrls: readonly string[]
  /** Persist carried-over addresses; rejects when they could not be stored. */
  rememberMigratedHubUrls: (urls: readonly string[]) => Promise<void>
}

const ServerContext = createContext<ServerContextValue | null>(null)

interface ServerProviderProps {
  readonly children?: React.ReactNode
  /** The query client of the next person; the app's own by default. */
  readonly createClient?: () => QueryClient
}

/** Single source of truth for the active server + auth token. Loads the
 *  persisted state on mount and exposes `save` / `signOut`. The `ServerStore`
 *  is constructed once (stable identity) over the AsyncStorage KV.
 *
 *  It also serves the query client: the one above it to the first person, a
 *  new one from `createClient` to each next one (`use-person-client.ts`). */
export function ServerProvider({ children, createClient = createQueryClient }: ServerProviderProps) {
  const store = useMemo(() => new ServerStore(asyncKvStore, { secrets: secureKvStore }), [])
  // The app's one renewer: its single flight and unsaved-rotation memory must be shared by the boot, a switch, the
  // timer, the 401 handler and the reports of the closed app (`shared-renewer.ts`).
  const renewer = sharedSessionRenewer()
  const { client: queryClient, epoch: personEpoch, startNext: startNextPerson } = usePersonClient(useQueryClient(), createClient)
  const [loading, setLoading] = useState(true)
  /** The boot installed an expired token: renew it once mounted. */
  const bootRenewRef = useRef(false)
  /** The server an explicit sign-out is ending right now. */
  const signingOutRef = useRef<string | null>(null)
  const [server, setServer] = useState<ServerConfig | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [sessionToken, setSessionToken] = useState<string | null>(null)
  const [accountUnsettled, setAccountUnsettled] = useState(false)
  const [servers, setServers] = useState<readonly SavedServer[]>([])
  // Last URL the operator typed/used — prefills the login screen, survives
  // sign-out AND aborted sign-in attempts (written on tap via rememberServerUrl).
  const [lastServerUrl, setLastServerUrl] = useState<string | null>(null)
  const [migratedHubUrls, setMigratedHubUrls] = useState<readonly string[]>([])
  // Probed endpoints for display, and the session-stable seed candidates.
  const [endpoints, setEndpoints] = useState<readonly DiscoveredEndpoint[]>([])
  const [initialCandidates, setInitialCandidates] = useState<readonly string[]>([])
  const [initialPinnedRouteUrl, setInitialPinnedRouteUrl] = useState<string | null>(null)
  const serverId = server?.id ?? null
  const { recordSaved, holdsAnothers, holdsKnownOther } = useMemoryOwner(serverId, token)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        // Before the first token read: the pre-switcher global token moves
        // into the active server's own slot, once.
        await migrateLegacyTokenSafely(store)
        // Web: before a stored session is dropped or settled below, and before
        // another tab replaces the copies the stores are reading.
        if (Platform.OS === 'web') await recordSaved(store)
        // Before any certificate is asked: what an app killed mid sign-out left signed in, or ringing.
        await finishSignOuts(store)
        await settleSignedOutCalls(store)
        const [activeServer, lastUrl] = await Promise.all([
          store.getActiveServer(),
          store.getLastServerUrl(),
        ])
        const activeToken = activeServer ? await store.getToken(activeServer.id) : null
        // An expired access token is renewed FIRST when a refresh token is
        // kept (D812); without one it must NOT count as "logged in" (it would
        // pass the auth gate and then fail every query with UNAUTHORIZED), and
        // it is cleared from storage too. (FIX 1/6)
        // The stored session is installed at once; an expired one is renewed
        // in the background after mount (`bootRenewRef`), never awaited here.
        let fresh: string | null = null
        if (activeServer && activeToken) {
          const plan = planStoredSession({
            token: activeToken,
            hasRefreshToken: (await store.getRefreshToken(activeServer.id)) !== null,
            isTokenUsable,
          })
          if (plan.status === 'ready') {
            fresh = plan.token
            bootRenewRef.current = plan.renewInBackground
          } else {
            fresh = await dropStoredSession(store, renewer, activeServer, activeToken)
          }
        } else if (activeServer) {
          // No session kept: a device certificate opens one (D855).
          fresh = await reopenWithCertificate(store, activeServer)
        }
        // Before any screen: what an app killed mid sign-in left of the previous person.
        if (activeServer) await (fresh === null ? settleNobody(activeServer) : settleArrival(activeServer, fresh))
        const [saved, unsettled] = await Promise.all([
          listServerSessions(store, isTokenUsable),
          activeServer !== null && fresh !== null ? holdsUnsettledCopies(activeServer.id, fresh) : false,
        ])
        if (cancelled) return
        setAccountUnsettled(unsettled)
        setServer(activeServer)
        setToken(fresh)
        setSessionToken(fresh)
        setServers(saved)
        void retryHubFiles(saved.map((known) => known.id))
        void retryHubConsent([...saved.map((known) => known.id), ...(activeServer === null ? [] : [activeServer.id])])
        setLastServerUrl(lastUrl)
        // Seed the connection race from the last session's cached endpoints.
        const cached = activeServer ? await store.getEndpoints(activeServer.id) : []
        if (cancelled) return
        setEndpoints(cached)
        setInitialCandidates(
          activeServer ? endpointsToCandidates(cached, activeServer.serverUrl) : [],
        )
        const pinned = activeServer ? await store.getPinnedRouteUrl(activeServer.id) : null
        if (cancelled) return
        // Drop a leftover IPv6 pin only when that URL is no longer a candidate.
        // An operator-enabled IPv6 viewer URL must survive cold launch.
        setInitialPinnedRouteUrl(
          pinned !== null && isIpv6Url(pinned) && !cached.some((e) => e.baseUrl === pinned)
            ? null
            : pinned,
        )
      } finally {
        if (!cancelled) {
          // Everything downstream — the auth gate, the transport, the camera
          // list — waits on this one AsyncStorage read. It is the first link
          // of the boot chain and the only one that is pure local I/O, so it
          // is the control for every network stage measured after it.
          markBoot('serverRestored')
          setLoading(false)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [store, renewer, recordSaved])

  const refreshServers = useCallback(async () => {
    setServers(await listServerSessions(store, isTokenUsable))
  }, [store])

  /** Install `next` + its token as the live session, re-seeding the
   *  connection race from that server's own endpoint cache and pin.
   *  `leaving` = the session belongs to another person than the one on screen;
   *  it runs last, so the replaced screens have no time to write again. */
  const applyActive = useCallback(
    async (next: ServerConfig, nextToken: string, leaving?: () => Promise<void>) => {
      const cached = await store.getEndpoints(next.id)
      const pinned = await store.getPinnedRouteUrl(next.id)
      if (leaving !== undefined) await leaving()
      const unsettled = await holdsUnsettledCopies(next.id, nextToken)
      // One commit from here: no screen is left on the previous person's client.
      if (leaving !== undefined) {
        startNextPerson()
        clearElectedOrigins()
      }
      setAccountUnsettled(unsettled)
      setServer(next)
      setToken(nextToken)
      setSessionToken(nextToken)
      setEndpoints(cached)
      setInitialCandidates(endpointsToCandidates(cached, next.serverUrl))
      setInitialPinnedRouteUrl(
        pinned !== null && isIpv6Url(pinned) && !cached.some((e) => e.baseUrl === pinned)
          ? null
          : pinned,
      )
    },
    [store, startNextPerson],
  )

  // The hub's own name follows the hub: asked on connect (public query, so it
  // works with any session state) and written next to the saved server. An old
  // hub or an offline one answers null and the stored name is left alone.
  const serverUrlOfActive = server?.serverUrl ?? null
  const signedInNow = token !== null
  useEffect(() => {
    if (serverId === null || serverUrlOfActive === null || !signedInNow) return undefined
    let cancelled = false
    void fetchServerName(serverUrlOfActive).then(async (info) => {
      // No answer = an old hub or offline: the stored name stays. A default name clears it.
      if (cancelled || info === null) return
      const name = customServerName(info)
      const current = (await store.getServers()).find((s) => s.id === serverId)
      if (current === undefined || current.name === (name ?? undefined)) return
      await store.setServerName(serverId, name)
      setServer((prev) => {
        if (prev === null || prev.id !== serverId) return prev
        const { name: _old, ...rest } = prev
        return name === null ? rest : { ...rest, name }
      })
      await refreshServers()
    })
    return () => {
      cancelled = true
    }
  }, [serverId, serverUrlOfActive, signedInNow, store, refreshServers])

  const save = useCallback(
    async (next: ServerConfig, session: SessionCredentials, options?: SaveOptions) => {
      const otherHub = serverId !== null && serverId !== next.id
      const held = await store.getToken(next.id)
      // Unproven is another person, also with no session left: a sign-out by an
      // earlier version cleared nothing. Only a token exchange is trusted without proof.
      const arrival = await arrivalOf(next.id, held, session.token)
      const trusted = options?.keepRefresh === true && !holdsKnownOther(next.id, session.token)
      const samePerson = arrival === 'same' || (arrival === 'unknown' && trusted)
      // Web: he signed in from another tab first, so what is stored is his while
      // this tab holds the previous person's, or nothing: a sync would send that as his.
      // The same when he is the one who left here and went on in the other tab.
      const signedInElsewhere =
        Platform.OS === 'web' &&
        samePerson &&
        ((arrival === 'same' && holdsAnothers(next.id, session.token)) || (await isSyncBaseFromAnotherTab(next.id)))
      const overLiveSession = !samePerson && !otherHub && held !== null
      if (overLiveSession) await flushAccountEdits()
      if (!samePerson) {
        await notePersonLeaving(next.id, held)
        // Before the next session is stored: a wake of the phone would send the old positions with it.
        await forgetPersonalDevice(next.id)
      }
      await store.upsertServer(next)
      await renewer.forget(next.id)
      await store.setSession(
        next.id,
        // Another person's refresh token is never kept under this one's session.
        samePerson && options?.keepRefresh === true && session.refreshToken === null
          ? { token: session.token, refresh: { kind: 'keep' } }
          : signInWrite(session),
      )
      await allowCalls(next.id)
      await store.setActive(next.id)
      const stored = (await store.getActiveServer()) ?? next
      if (samePerson) await settlePerson(stored, session.token)
      if (signedInElsewhere) {
        await startAgainForOtherTabsPerson(stored)
        return
      }
      // The hub left behind keeps what ITS person has there; only the answers on screen go.
      const leaving = async (): Promise<void> => {
        if (!samePerson) await forgetPerson(stored, session.token)
      }
      await applyActive(stored, session.token, samePerson && !otherHub ? undefined : leaving)
      if (overLiveSession) useAppStore.getState().resetSession()
      await refreshServers()
    },
    [store, renewer, serverId, holdsAnothers, holdsKnownOther, applyActive, refreshServers],
  )

  const switchServer = useCallback(
    async (targetId: string): Promise<SwitchOutcome> => {
      const outcome = await switchToServer(targetId, {
        store,
        queryCache: queryClient,
        isTokenUsable,
      })
      log.info('server-store', 'Server switch', { status: outcome.status })
      if (outcome.status !== 'switched') {
        await refreshServers()
        return outcome
      }
      const fresh = await freshenActive(store, renewer, outcome.server, outcome.token)
      if (fresh === null) {
        await refreshServers()
        return { status: 'needs-login', serverUrl: outcome.server.serverUrl }
      }
      // Web: somebody else signed in there from another tab, or the same person
      // went on there, and this one still holds what it read before (the grids of
      // every hub are one list).
      if (Platform.OS === 'web' && (holdsAnothers(targetId, fresh) || (await isSyncBaseFromAnotherTab(targetId)))) {
        await settleArrival(outcome.server, fresh)
        await startAgainForOtherTabsPerson(outcome.server)
        return { ...outcome, token: fresh }
      }
      // The person signed in there may be another one: a client of his own.
      await applyActive(outcome.server, fresh, () => settleArrival(outcome.server, fresh))
      await refreshServers()
      return { ...outcome, token: fresh }
    },
    [store, renewer, queryClient, holdsAnothers, applyActive, refreshServers],
  )

  const removeServer = useCallback(
    async (targetId: string) => {
      const removed = beginSignOut(targetId)
      try {
        await beginLeaving(targetId, false)
        const wasActive = targetId === serverId
        const target = (await store.getServers()).find((s) => s.id === targetId)
        // As the person sees it now: removing an entry they already signed out of ends no other session in this browser.
        const signedIn = (await store.getToken(targetId)) !== null
        // Push and device at that hub, and its key slot on the phone, BEFORE the sign-out below ends the session the
        // revoke is authorised by (and a retry holds aside).
        // First: it takes the registration off the phone before it asks anybody anything.
        if (target !== undefined) await revokePushForRemovedHub(targetId)
        if (wasActive) await flushAccountEdits()
        if (target !== undefined) await stopPositionReports(targetId)
        if (target !== undefined && signedIn) await signOutOnHub(store, target, false)
        // A removed hub leaves no live credential behind: revoke if reachable, forget either way.
        if (target !== undefined) await forgetDeviceForServer(store, target)
        // While the hub is still saved: an app that dies here must not keep reporting for a hub nobody sees any more.
        if (target !== undefined) await forgetPersonalDevice(targetId)
        await renewer.forget(targetId)
        if (target !== undefined) await noteHubFilesLeaving(targetId)
        await store.removeServer(targetId)
        await unpairWatchHub(targetId)
        if (target !== undefined) await forgetPerson(target, null)
        if (target !== undefined) await forgetHubFiles(targetId)
        if (target !== undefined) await forgetHubConsent(targetId)
        if (wasActive) {
          startNextPerson()
          clearElectedOrigins()
          setServer(null)
          setToken(null)
          setSessionToken(null)
          setEndpoints([])
          setInitialCandidates([])
          setInitialPinnedRouteUrl(null)
        }
        setLastServerUrl(await store.getLastServerUrl())
        await refreshServers()
      } finally {
        removed(await endLeaving(store, targetId))
      }
    },
    [store, renewer, serverId, startNextPerson, refreshServers],
  )

  const endActiveSession = useCallback(async (options?: { readonly everywhere?: boolean }): Promise<LogoutOutcome> => {
    const everywhere = options?.everywhere === true
    // A link stashed for the session that is ending never replays on the next login.
    discardPendingDeepLink()
    // Before the first request: an app that dies during one still finds the sign-out.
    if (server !== null) await beginLeaving(server.id, true)
    // The account copies go with the session: what is still unsent leaves now.
    await flushAccountEdits()
    if (server !== null) await stopPositionReports(server.id)
    // The hub first: once the tokens are dropped here nothing can end it.
    const ended = server === null ? 'done' : await signOutOnHub(store, server, everywhere)
    if (everywhere && ended !== 'done') return ended
    if (server !== null) {
      await renewer.forget(server.id)
      await notePersonLeaving(server.id, await store.getToken(server.id))
      await store.clearToken(server.id, 'sign-out')
      await forgetCalls(server.id)
      // An explicit sign-out must stick: the certificate stays, but stops
      // signing in on its own until the operator signs in again on purpose.
      await setAutoLogin(deviceCertDeps, server.id, false).catch((err: unknown) => {
        log.warn('device-cert', 'Could not pause certificate sign-in', {
          message: err instanceof Error ? err.message : String(err),
        })
      })
      // Late, with only local steps left before the screens go: they would read the emptied registration as a new phone.
      await personSignedOut(server)
      // A screen still mounted may have renewed since: that must not outlive the sign-out either.
      await renewer.forget(server.id)
      if ((await store.getToken(server.id)) !== null) await store.clearToken(server.id, 'sign-out')
    }
    // One commit: no screen is left on this person's answers without his token.
    startNextPerson()
    setToken(null)
    setSessionToken(null)
    // The token is gone: no address elected for this session keeps a claim on the next one.
    // HERE and not at the top: the hub is told first and that wait is long enough for a screen
    // still mounted to run a new election, which a clear made before it would not undo.
    clearElectedOrigins()
    // The Admin and node UIs this session opened are over (the hub ended the
    // Admin sessions with this one); the next session starts from its own launch app.
    useAppStore.getState().resetSession()
    await refreshServers()
    return ended
  }, [store, renewer, server, startNextPerson, refreshServers])

  // The app's own polls fail while the session is ending: `signedOutByHub` must
  // not take that for the hub ending it, and let the certificate reopen it.
  const signOut = useCallback(
    async (options?: { readonly everywhere?: boolean }): Promise<LogoutOutcome> => {
      signingOutRef.current = serverId
      const ended = serverId === null ? null : beginSignOut(serverId)
      try {
        return await endActiveSession(options)
      } finally {
        const stayed = serverId !== null && (await endLeaving(store, serverId))
        signingOutRef.current = null
        ended?.(stayed)
      }
    },
    [store, serverId, endActiveSession],
  )

  const serverSession = useCallback(
    async (targetId: string, opts?: { readonly renew?: boolean }): Promise<ServerSession | null> => {
      const target = (await store.getServers()).find((s) => s.id === targetId)
      const stored = await store.getToken(targetId)
      if (target === undefined || stored === null) return null
      const candidates = endpointsToCandidates(await store.getEndpoints(targetId), target.serverUrl)
      const fresh = await freshenStoredSession({
        token: stored,
        hasRefreshToken: (await store.getRefreshToken(targetId)) !== null,
        // The hub refused the token it was sent: it is not usable, whatever its `exp` says.
        isTokenUsable: opts?.renew === true ? () => false : isTokenUsable,
        // Not only the saved address: a hub reachable at another cached one must renew too.
        // The refresh token goes only to addresses that answered as a Dominevo hub, never to a stale address now held by another device.
        // The identity probe (1.5 s, in parallel) shares the 4 s `FRESHEN_TIMEOUT_MS` with the renewal: it leaves 2.5 s for the renewal itself.
        renew: async () => {
          const outcome = await renewAcrossCandidates(
            (await verifyServerCandidates(candidates, identityProbeDeps())).map((c) => c.url),
            (serverUrl) => renewer.renew(targetId, { serverUrl, currentToken: stored, client: null }),
          )
          // The hub answered no: a server nobody looks at has nobody else to hear it.
          if (outcome.status === 'refused') void settleRefusedServer(targetId)
          return outcome
        },
      })
      if (fresh.status !== 'ready') return null
      return { token: fresh.token, candidates }
    },
    [store, renewer],
  )

  const serverCandidates = useCallback(
    async (targetId: string): Promise<readonly string[]> => {
      const target = (await store.getServers()).find((s) => s.id === targetId)
      return target === undefined ? [] : endpointsToCandidates(await store.getEndpoints(targetId), target.serverUrl)
    },
    [store],
  )

  const signOutServer = useCallback(
    async (targetId: string, options?: { readonly everywhere?: boolean }): Promise<LogoutOutcome> => {
      if (targetId === serverId) return signOut(options)
      const target = (await store.getServers()).find((s) => s.id === targetId)
      if (target === undefined) return 'done'
      const signedOut = beginSignOut(targetId)
      try {
        const everywhere = options?.everywhere === true
        // An "everywhere" that fails leaves him signed in to a hub nothing registers again until it is on screen.
        await beginLeaving(targetId, !everywhere)
        await stopPositionReports(targetId)
        const ended = await signOutOnHub(store, target, everywhere)
        // "Everywhere" signs out here only when the hub did, as for the active server.
        if (everywhere && ended !== 'done') return ended
        await renewer.forget(targetId)
        await notePersonLeaving(targetId, await store.getToken(targetId))
        await store.clearToken(targetId, 'sign-out')
        await forgetCalls(targetId)
        await setAutoLogin(deviceCertDeps, targetId, false).catch((err: unknown) => {
          log.warn('device-cert', 'Could not pause certificate sign-in', {
            message: err instanceof Error ? err.message : String(err),
          })
        })
        await personSignedOut(target)
        await refreshServers()
        return ended
      } finally {
        signedOut(await endLeaving(store, targetId))
      }
    },
    [store, renewer, serverId, signOut, refreshServers],
  )

  const switchToCertificate = useCallback(async (): Promise<CertSwitchOutcome> => {
    if (server === null) return 'kept'
    const targets = await deviceTargetsFor(store, server)
    return switchToCertificateSession({
      targets,
      captureOld: async () => {
        const token = await store.getToken(server.id)
        return token === null ? null : { token, refreshToken: await store.getRefreshToken(server.id) }
      },
      // Whoever the code was issued for, who need not be the person signed in: `save` compares them.
      install: (session) => save(server, { token: session.token, refreshToken: session.refreshToken }),
      endOld: (old) =>
        logoutFromHub({ serverUrl: server.serverUrl, token: old.token, refreshToken: old.refreshToken, everywhere: false }),
    })
  }, [store, server, save])

  // The hub ended a session (a refused renewal): clear ONLY the local tokens,
  // never the hub cookie, so the auth gate falls back to login — and a
  // still-valid hub-served web session can silently re-provision. Only while
  // it is still the active server: a refusal resolving after a switch must not
  // sign the new hub out. What the person left stays for him to come back to
  // (unsent edits, activity marks) and goes when somebody else signs in.
  const signedOutByHub = useCallback(
    async (endedServerId: string) => {
      if (signingOutRef.current === endedServerId) return
      await renewer.forget(endedServerId)
      // A sign-out or a sign-in that starts from here on wins: the slot is no longer this session's.
      const session = renewer.generation(endedServerId)
      const overtaken = (): boolean =>
        renewer.generation(endedServerId) !== session || signingOutRef.current === endedServerId
      await notePersonLeaving(endedServerId, await store.getToken(endedServerId))
      if (overtaken()) return
      await store.clearToken(endedServerId, 'hub-refused-session')
      if (endedServerId !== serverId) {
        const ended = (await store.getServers()).find((s) => s.id === endedServerId)
        if (ended !== undefined && !overtaken()) await settleNobody(ended)
        return
      }
      // A device certificate signs in again by itself (D855): the session
      // ended, the credential may well stand.
      if (server !== null) {
        await silenceCalls(server.id)
        const reopened = await reopenWithCertificate(store, server, overtaken)
        if (overtaken()) return
        if (reopened !== null) {
          // Not the same person = nobody can tell who was signed in.
          const same = (await arrivalOf(server.id, null, reopened)) === 'same'
          if (same) await settlePerson(server, reopened)
          const leaving = async (): Promise<void> => {
            await forgetPersonalDevice(server.id)
            await forgetPerson(server, reopened)
          }
          await applyActive(server, reopened, same ? undefined : leaving)
          await refreshServers()
          return
        }
        await settleNobody(server)
        if (overtaken()) return
      }
      // Say WHY the person lands on the login screen, then stop everything
      // that was running for this server: the gate unmounts the players and
      // embeds, and the replaced query client is cancelled and cleared so no
      // poll or subscription answers (or retries) against the dead session.
      useSessionNotice.getState().setEnded(server?.label ?? endedServerId)
      startNextPerson()
      setToken(null)
      setSessionToken(null)
      clearElectedOrigins()
      useAppStore.getState().resetSession()
      await refreshServers()
    },
    [store, renewer, serverId, server, applyActive, startNextPerson, refreshServers],
  )

  // Web: another tab signed somebody else in, and the shared vault already holds
  // his session and his copies.
  const personReplaced = useCallback(async () => {
    if (server === null) return
    await renewer.forget(server.id)
    // A browser cannot report, so there is no registration of the new person to lose.
    await startAgainForOtherTabsPerson(server, async () => {
      await forgetPersonalDevice(server.id)
    })
  }, [renewer, server])

  // Silent renewal (D812): the live token changes; `sessionToken` does not, so
  // the transport and the per-session caches are left alone.
  const { renewSession, attachSystem, getLiveToken, refreshCredential } = useSessionRenewal({
    renewer,
    server,
    token,
    onRenewed: setToken,
    onSignedOut: signedOutByHub,
    onPersonReplaced: personReplaced,
    holdsAnothers,
  })

  // Cold start with an expired token: the app is already up on the stored
  // session; the renewal runs now. Refused signs out (`signedOutByHub`); a
  // failure keeps the session and the scheduled retry picks it up.
  useEffect(() => {
    if (loading || token === null || !bootRenewRef.current) return
    bootRenewRef.current = false
    void renewSession('resume')
  }, [loading, token, renewSession])

  // ONE place a session change is seen — derived from the state every sign-in
  // and sign-out path already writes, so no handler can forget it. Another
  // person gets another client (`use-person-client.ts`); this is for the SAME
  // person under a new session, whose rights may differ: what no key scopes to
  // the session is RESET (to pending, refetched if on screen). The first
  // identity after boot is adopted, not a change.
  const session = sessionIdentity(server?.serverUrl ?? null, sessionToken)
  const adoptedSessionRef = useRef<string | null>(null)
  useEffect(() => {
    if (loading) return
    const previous = adoptedSessionRef.current
    adoptedSessionRef.current = session
    if (previous === null || previous === session) return
    for (const queryKey of PER_SESSION_QUERY_PREFIXES) {
      void queryClient.resetQueries({ queryKey: [...queryKey] })
    }
  }, [loading, session, queryClient])

  // Persist + surface freshly-probed endpoints. Keyed on the active server id so
  // each hub keeps its own cache; identity changes only when the server changes
  // (which is itself a reconnect), so it's stable across mid-session probes.
  const onEndpointsDiscovered = useCallback(
    (next: readonly DiscoveredEndpoint[]) => {
      if (!serverId) return
      void store.setEndpoints(serverId, next)
      setEndpoints(next)
    },
    [store, serverId],
  )

  const onProfileAddress = useCallback(
    (verdict: ProfileAddressVerdict) => {
      if (!serverId) return
      void store.applyAddressVerdict(serverId, verdict).then(async (updated) => {
        if (updated === null) return
        log.warn('server-store', 'Saved profile address refreshed from the hub', {
          verdict: verdict.kind,
          ...(verdict.kind === 'replace' ? { serverUrl: verdict.serverUrl } : {}),
        })
        setServer((prev) => (prev !== null && prev.id === serverId ? updated : prev))
        await refreshServers()
      })
    },
    [store, serverId, refreshServers],
  )

  const persistPinnedRouteUrl = useCallback(
    async (url: string | null) => {
      if (!serverId) return
      await store.setPinnedRouteUrl(serverId, url)
    },
    [store, serverId],
  )

  const rememberServerUrl = useCallback(
    async (url: string) => {
      setLastServerUrl(url)
      await store.setLastServerUrl(url)
    },
    [store],
  )

  const rememberMigratedHubUrls = useCallback(
    async (urls: readonly string[]) => {
      setMigratedHubUrls(await store.addMigratedHubUrls(urls))
    },
    [store],
  )

  useEffect(() => {
    let cancelled = false
    void store.getMigratedHubUrls().then(
      (urls) => {
        if (!cancelled) setMigratedHubUrls(urls)
      },
      (e: unknown) => {
        log.warn('login', 'Could not read the migrated hub addresses', { error: e instanceof Error ? e.message : String(e) })
      },
    )
    return () => {
      cancelled = true
    }
  }, [store])

  const value = useMemo<ServerContextValue>(
    () => ({
      personEpoch,
      loading,
      server,
      token,
      sessionToken,
      accountUnsettled,
      endpoints,
      initialCandidates,
      initialPinnedRouteUrl,
      persistPinnedRouteUrl,
      onEndpointsDiscovered,
      onProfileAddress,
      servers,
      save,
      switchServer,
      removeServer,
      signOut,
      serverSession,
      serverCandidates,
      signOutServer,
      switchToCertificateSession: switchToCertificate,
      renewSession,
      attachSystem,
      getLiveToken,
      refreshCredential,
      lastServerUrl,
      rememberServerUrl,
      migratedHubUrls,
      rememberMigratedHubUrls,
    }),
    [
      personEpoch,
      loading,
      server,
      token,
      sessionToken,
      accountUnsettled,
      endpoints,
      initialCandidates,
      initialPinnedRouteUrl,
      persistPinnedRouteUrl,
      onEndpointsDiscovered,
      onProfileAddress,
      servers,
      save,
      switchServer,
      removeServer,
      signOut,
      serverSession,
      serverCandidates,
      signOutServer,
      switchToCertificate,
      renewSession,
      attachSystem,
      getLiveToken,
      refreshCredential,
      lastServerUrl,
      rememberServerUrl,
      migratedHubUrls,
      rememberMigratedHubUrls,
    ],
  )

  return (
    <ServerContext.Provider value={value}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ServerContext.Provider>
  )
}

export function useServer(): ServerContextValue {
  const ctx = useContext(ServerContext)
  if (!ctx) throw new Error('useServer must be used within ServerProvider')
  return ctx
}

function isTokenUsable(token: string): boolean {
  return !isJwtExpired(token)
}

/**
 * The token to install for a stored session about to become active, renewing
 * an expired one first (`freshen-session.ts`); `null` = signed out, and its
 * stored tokens are dropped.
 */
async function freshenActive(
  store: ServerStore,
  renewer: SessionRenewer,
  server: ServerConfig,
  token: string,
): Promise<string | null> {
  const fresh = await freshenStoredSession({
    token,
    hasRefreshToken: (await store.getRefreshToken(server.id)) !== null,
    isTokenUsable,
    renew: () => renewer.renew(server.id, { serverUrl: server.serverUrl, currentToken: token, client: null }),
  })
  if (fresh.status === 'ready') return fresh.token
  // Signed out or replaced meanwhile: what is stored now is not this session's to drop.
  if (fresh.status === 'superseded') return null
  return dropStoredSession(store, renewer, server, token)
}

/** The stored session is gone: drop its tokens; a device certificate may still open one. What its person left waits
 *  for whoever signs in next (`settlePerson`, by the caller). */
async function dropStoredSession(
  store: ServerStore,
  renewer: SessionRenewer,
  server: ServerConfig,
  token: string,
): Promise<string | null> {
  await renewer.forget(server.id)
  await notePersonLeaving(server.id, token)
  await store.clearToken(server.id, 'stored-session-unrenewable')
  await silenceCalls(server.id)
  // The session is gone, the device certificate may not be (D855).
  const reopened = await reopenWithCertificate(store, server)
  if (reopened === null) await settleNobody(server)
  return reopened
}

/**
 * End a server's session on the hub (`hub-logout.ts`) with whatever it has
 * stored. Bounded by `waitMs` when given: a hub that cannot be reached must
 * not hold a plain sign-out (it counts as `failed`).
 */
async function endSessionOnHub(
  store: ServerStore,
  server: ServerConfig,
  everywhere: boolean,
  waitMs: number | null,
): Promise<LogoutOutcome> {
  const token = await store.getToken(server.id)
  if (token === null) return 'done'
  const ending = logoutFromHub({
    serverUrl: server.serverUrl,
    token,
    refreshToken: await store.getRefreshToken(server.id),
    everywhere,
    // Only a refused "everywhere" leaves the person signed in, so only that one needs the renewed pair stored. A plain sign-out
    // outlives `waitMs` in the background, and by then the renewer has let go of the session.
    ...(everywhere
      ? { renewStored: () => renewSessionForSignOut(server.id, { serverUrl: server.serverUrl, currentToken: token }) }
      : {}),
  })
  if (waitMs === null) return ending
  const outcome = await logoutWithin(ending, waitMs)
  if (outcome !== 'done') log.warn('server-store', 'Hub sign-out did not complete', { outcome })
  return outcome
}

/**
 * An explicit sign-out: the server's session on the hub and, when that hub
 * serves this page, the browser's own session with it (`browser-sign-out.ts`).
 * Together, so a silent hub is waited for once. "Everywhere" ends the browser's
 * only after the hub agreed: until then the person stays signed in.
 *
 * The hub may be saved under another address than the page's (the public one,
 * from a page opened on the LAN), so the addresses it announced count too.
 */
async function signOutOnHub(store: ServerStore, server: ServerConfig, everywhere: boolean): Promise<LogoutOutcome> {
  const leaving = await store.getToken(server.id)
  const servesPage =
    Platform.OS === 'web' && endpointsToCandidates(await store.getEndpoints(server.id), server.serverUrl).some(servesThisPage)
  const browser = async (): Promise<void> => {
    if (servesPage) await signOutBrowser(leaving, LOGOUT_WAIT_MS)
  }
  if (!everywhere) return (await Promise.all([endSessionOnHub(store, server, false, LOGOUT_WAIT_MS), browser()]))[0]
  const ended = await endSessionOnHub(store, server, true, null)
  if (ended === 'done') await browser()
  return ended
}

/** The legacy-token move must never block the boot: a failure leaves the
 *  legacy key for the next launch to retry (see `migrateLegacyToken`). */
async function migrateLegacyTokenSafely(store: ServerStore): Promise<void> {
  try {
    const outcome = await store.migrateLegacyToken()
    if (outcome !== 'none') log.info('server-store', 'Legacy token migration', { outcome })
  } catch (err) {
    log.warn('server-store', 'Legacy token migration failed', {
      message: err instanceof Error ? err.message : String(err),
    })
  }
}
