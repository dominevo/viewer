/**
 * The server a page is ABOUT (planning#1118).
 *
 * Everything in the app is written against the ACTIVE server: `useConnection()` is its live System, `useServer()` its
 * session. The settings page of a saved server can be opened for a server that is not the active one, and its
 * sections must then talk to THAT hub with THAT server's saved session. A `ServerScopeProvider` states which server
 * a subtree is about and hands it the client for it; a section asks `useServerScope()` and does not know which case
 * it is in:
 *
 *  - the ACTIVE server: the live System's client, exactly as before;
 *  - any other saved server: a wire client (`wire-client.ts`) over its saved session, renewed when expired.
 *
 * Outside a provider the scope IS the active server, so a section used anywhere else behaves as it always did.
 * `state` says whether the hub answered: a page of an unreachable server renders "not reachable", never a spinner.
 */
import React, { createContext, useCallback, useContext, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useServer, type ServerSession } from '../app/ServerProvider.js'
import { useConnection } from './ConnectionProvider.js'
import { useServerReachability } from './use-server-reachability.js'
import { createWireClient, HubUnreachableError } from './wire-client.js'
import { log } from '../lib/logger.js'
import { isUnauthorizedError } from '../auth/unauthorized.js'
import { toSessionUser, useMe, type SessionUser } from '../data/use-me.js'
import type { AuthSelfServiceClient } from '../data/sign-in-methods.js'
import type { ServerConfig } from './server-store.js'
import type { LogoutOutcome } from '../auth/hub-logout.js'

/** Whether the hub of the scoped server answered. */
/**
 * `checking` = the active server's link is coming up; `unknown` = a saved server nobody has asked yet (or the answer
 * is still on its way): neither claims the hub is absent. `signed-out` is the stored session's, not the network's.
 */
export type ServerReach = 'checking' | 'unknown' | 'reachable' | 'unreachable' | 'signed-out'

export interface ServerScopeValue {
  /** The saved server this scope is about; `null` only for an active scope before a server is loaded. */
  readonly server: ServerConfig | null
  readonly active: boolean
  readonly reach: ServerReach
  /** Who the saved session is, once the hub answered. */
  readonly user: SessionUser | null
  /** The session's access token as keyed on, `null` while unknown. Never sent anywhere but the hub. */
  readonly sessionToken: string | null
  /** The hub client for THIS server; throws `not connected` / `HubUnreachableError` like the SDK client would. */
  readonly client: () => AuthSelfServiceClient
  /** Ask the hub again after `unreachable`. */
  readonly retry: () => void
  /** Sign out of THIS server (the server stays saved); `everywhere` ends every session of the user. */
  readonly signOut: (options?: { readonly everywhere?: boolean }) => Promise<LogoutOutcome>
}

const ServerScopeContext = createContext<ServerScopeValue | null>(null)

/** The active server as a scope: the live client, the live connection's state. */
function useActiveScope(): ServerScopeValue {
  const { controller, state } = useConnection()
  const { server, sessionToken, signOut, servers } = useServer()
  const { data: me, refetch } = useMe()
  const client = useCallback((): AuthSelfServiceClient => {
    const system = controller.getSystem()
    if (!system) throw new Error('not connected')
    // Documented type boundary: see `AuthSelfServiceClient`.
    return system.trpcClient as unknown as AuthSelfServiceClient
  }, [controller])
  // The active server is signed in unless its saved entry says otherwise: the sign-in gate owns the rest.
  const signedIn = servers.find((s) => s.id === server?.id)?.signedIn ?? true
  const reach: ServerReach = !signedIn ? 'signed-out' : state === 'connected' ? 'reachable' : state === 'connecting' ? 'checking' : 'unreachable'
  return useMemo(
    () => ({
      server,
      active: true,
      reach,
      user: me ?? null,
      sessionToken,
      client,
      retry: () => void refetch(),
      signOut: (options) => signOut(options),
    }),
    [server, reach, me, sessionToken, client, refetch, signOut],
  )
}

interface Probe {
  readonly signedOut: boolean
  readonly user: SessionUser | null
  readonly token: string | null
}

/**
 * A saved server that is not the active one. Whether its hub ANSWERS is the auth-free `/health` race
 * (`useServerReachability`); "signed out" is the stored session. `auth.me` runs only once the hub answered, only for
 * the account details, and its failure never turns a reachable hub into an unreachable one.
 */
function useRemoteScope(serverId: string): ServerScopeValue {
  const { servers, serverSession, signOutServer } = useServer()
  const server = servers.find((s) => s.id === serverId) ?? null
  const storedSignedOut = server !== null && !server.signedIn
  const session = useCallback(async (opts?: { readonly renew?: boolean }): Promise<ServerSession | null> => serverSession(serverId, opts), [serverSession, serverId])
  const wire = useMemo(() => createWireClient<AuthSelfServiceClient>({ session }), [session])
  const { reachability, refetch: recheck } = useServerReachability(serverId, server !== null && !storedSignedOut)
  const probe = useQuery<Probe>({
    queryKey: ['v2', 'server-scope', serverId, server?.serverUrl ?? null, server?.signedIn ?? false],
    enabled: server !== null && !storedSignedOut && reachability === 'reachable',
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<Probe> => {
      const current = await session()
      if (current === null) return { signedOut: true, user: null, token: null }
      try {
        return { signedOut: false, user: toSessionUser(await wire.auth.me.query()), token: current.token }
      } catch (err) {
        if (isUnauthorizedError(err)) return { signedOut: true, user: null, token: null }
        if (!(err instanceof HubUnreachableError)) log.warn('server-scope', 'auth.me probe failed', { serverId, message: err instanceof Error ? err.message : String(err) })
        return { signedOut: false, user: null, token: current.token }
      }
    },
  })
  const reach: ServerReach = storedSignedOut || probe.data?.signedOut === true ? 'signed-out' : reachability
  const refetchMe = probe.refetch
  const retry = useCallback(() => {
    recheck()
    if (reachability === 'reachable') void refetchMe()
  }, [recheck, refetchMe, reachability])
  const signOut = useCallback((options?: { readonly everywhere?: boolean }) => signOutServer(serverId, options), [signOutServer, serverId])
  return useMemo(
    () => ({
      server,
      active: false,
      reach,
      user: probe.data?.user ?? null,
      sessionToken: probe.data?.token ?? null,
      client: () => wire,
      retry,
      signOut,
    }),
    [server, reach, probe.data, wire, retry, signOut],
  )
}

function ActiveScopeProvider({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  return <ServerScopeContext.Provider value={useActiveScope()}>{children}</ServerScopeContext.Provider>
}

function RemoteScopeProvider({ serverId, children }: { readonly serverId: string; readonly children: React.ReactNode }): React.JSX.Element {
  return <ServerScopeContext.Provider value={useRemoteScope(serverId)}>{children}</ServerScopeContext.Provider>
}

/** States that the subtree is about `serverId`: its sections talk to that hub, with that server's saved session. */
export function ServerScopeProvider({ serverId, children }: { readonly serverId: string; readonly children: React.ReactNode }): React.JSX.Element {
  const { server } = useServer()
  return server?.id === serverId ? (
    <ActiveScopeProvider>{children}</ActiveScopeProvider>
  ) : (
    // Keyed: another server is another scope, never the previous one's probe.
    <RemoteScopeProvider key={serverId} serverId={serverId}>
      {children}
    </RemoteScopeProvider>
  )
}

/** The scope of the page; the active server's when no provider says otherwise. */
export function useServerScope(): ServerScopeValue {
  const scoped = useContext(ServerScopeContext)
  const active = useActiveScope()
  return scoped ?? active
}
