/**
 * Keeping the active session alive (D812) — the React half of
 * `auth/session-renewer.ts`.
 *
 * One entry, `renewSession(reason)`, for the three moments a renewal is due:
 *
 *  - `scheduled` — before the access token expires (half its remaining life,
 *    `refreshDelayMs`): with 2 h tokens, about once an hour while in use;
 *  - `resume` — the app comes to the foreground with a token that has expired
 *    (or is about to) while it was suspended and no timer could run;
 *  - `unauthorized` — the hub refused the token (a query, the connect probe,
 *    the resume probe). Renew first; ONLY a refused renewal signs out.
 *
 * A renewal updates the live token everywhere it is used: React state (every
 * Bearer-header fetch reads it), storage (`session-renewer.ts`, rotated
 * refresh token first) and the live `System` in place — no reconnect, unless
 * the token was refused, the open socket was handshaken with another token
 * (a socket authenticates once: one opened with a dead token — anonymous,
 * after a cold start with an expired one — stays unauthenticated until it
 * reconnects), or the renewal moved to a new session. In the last case the
 * superseded session is then ended on the hub.
 *
 * Concurrent callers share one renewal and its side effects: a burst of
 * UNAUTHORIZED queries is one refresh and at most one reconnect.
 */
import { useCallback, useEffect, useRef } from 'react'
import { AppState, Platform } from 'react-native'
import { sessionTokenKey, type ServerConfig } from '../connection/server-store.js'
import type { SessionRenewer } from '../auth/session-renewer.js'
import type { RenewClient, RenewOutcome } from '../auth/refresh-session.js'
import { logoutFromHub } from '../auth/hub-logout.js'
import { isJwtExpired, refreshDelayMs } from '../auth/session-token.js'
import { setUnauthorizedHandler } from '../auth/unauthorized-signal.js'
import { createRenewalCooldown } from '../auth/renewal-cooldown.js'
import { onRenewedInBackground } from '../auth/background-renewal.js'
import { log } from '../lib/logger.js'
import type { HoldsAnothers } from './use-memory-owner.js'

/** `credential` — the SDK asks BEFORE a handshake (expired token, or a 4401): it handshakes with the result itself. */
export type RenewReason = 'scheduled' | 'resume' | 'unauthorized' | 'credential'

/** The slice of the live SDK `System` a renewal touches. */
export interface LiveSystem {
  readonly serverUrl: string
  readonly trpcClient: unknown
  setToken(token: string): void
  reconnect(): void
  /** The open socket authenticated (at its handshake) with another token, or anonymously. */
  isSocketTokenStale(): boolean
}

/** How the connection lends its live System; `null` detaches. */
export type AttachSystem = (getSystem: (() => LiveSystem | null) | null) => void

/** Retry a renewal that could not run (offline, no connection) this soon. */
const RETRY_EXPIRED_MS = 60_000
/** On resume, renew a token that expires within this window. */
const RESUME_SKEW_MS = 60_000
/**
 * UNAUTHORIZED answers this soon after a renewal are requests that left with
 * the OLD token, landing late — renewing again for each would rotate the
 * refresh token in a loop and run into the hub's rate limit.
 */
const STRAGGLER_WINDOW_MS = 15_000

const UNAVAILABLE: RenewOutcome = { status: 'unavailable' }

export interface SessionRenewalOptions {
  /** Shared with the boot and switch paths (single flight per server). */
  readonly renewer: SessionRenewer
  readonly server: ServerConfig | null
  /** The live access token. */
  readonly token: string | null
  /** Install a renewed token as the live one (React state). */
  readonly onRenewed: (token: string) => void
  /** The hub ended this server's session: forget it locally. */
  readonly onSignedOut: (serverId: string) => Promise<void>
  /** The stored session is now another person's (web: a sign-in in another tab). */
  readonly onPersonReplaced: () => Promise<void>
  /** Whose data this tab still holds, also with no session left. */
  readonly holdsAnothers: HoldsAnothers
}

/** One renewal in flight and who it is for: a sign-out or a new sign-in moves
 *  the session, and the next one never joins it. */
interface RenewalFlight {
  readonly session: string
  /** An `unauthorized` caller joined: reconnect after it. */
  reconnect: boolean
  promise: Promise<RenewOutcome>
}

export interface SessionRenewal {
  readonly renewSession: (reason: RenewReason) => Promise<RenewOutcome>
  readonly attachSystem: AttachSystem
  /** The live access token, for a System BUILT while a renewal is in flight. */
  readonly getLiveToken: () => string | null
  /**
   * For `SystemConfig.refreshCredential`. STABLE identity (it sits in the
   * transport's config, and a new one would redial); always runs the latest renewal.
   */
  readonly refreshCredential: () => Promise<void>
}

export function useSessionRenewal(options: SessionRenewalOptions): SessionRenewal {
  const { renewer, server, token, onRenewed, onSignedOut, onPersonReplaced, holdsAnothers } = options

  const tokenRef = useRef(token)
  const serverRef = useRef(server)
  const systemRef = useRef<(() => LiveSystem | null) | null>(null)
  const flightRef = useRef<RenewalFlight | null>(null)
  const cooldownRef = useRef(createRenewalCooldown())
  const lastRenewedRef = useRef<{
    /** The {@link RenewalFlight.session} it renewed. */
    readonly session: string
    readonly at: number
    readonly outcome: RenewOutcome
    /** Stragglers that reconnected for this renewal (at most one). */
    reconnected: boolean
    /** The reconnect did not help; logged once, no further reconnect. */
    stranded: boolean
  } | null>(null)
  useEffect(() => {
    tokenRef.current = token
    serverRef.current = server
  }, [token, server])

  const getLiveToken = useCallback((): string | null => tokenRef.current, [])

  const attachSystem = useCallback<AttachSystem>((getSystem) => {
    systemRef.current = getSystem
  }, [])

  /** The active server AND which of its sessions: what one renewal answered says nothing about the next session. */
  const sessionNow = useCallback((): string | null => {
    const id = serverRef.current?.id
    return id === undefined ? null : `${id}#${String(renewer.generation(id))}`
  }, [renewer])

  const run = useCallback(async (reason: RenewReason, flight: RenewalFlight): Promise<RenewOutcome> => {
    const active = serverRef.current
    const current = tokenRef.current
    if (active === null || current === null) return UNAVAILABLE
    // Only the REQUEST uses the System seen now. The token lands on the one
    // that exists when the answer arrives: a cold start renews in the commit
    // that ends `loading`, and the connected subtree (the System) mounts during
    // the round trip.
    const requestSystem = systemRef.current?.() ?? null
    const outcome = await renewer.renew(active.id, {
      serverUrl: requestSystem?.serverUrl ?? active.serverUrl,
      currentToken: current,
      // Documented type boundary: see `RenewClient`.
      client: requestSystem === null ? null : (requestSystem.trpcClient as RenewClient),
    })
    const system = systemRef.current?.() ?? null
    const { reconnect } = flight
    // Switched away meanwhile: the renewer stored it in that server's slot,
    // and the live state now belongs to another server.
    if (serverRef.current?.id !== active.id) return outcome
    // Signed out, or somebody signed in, meanwhile: that session is not this one's to touch.
    if (outcome.status === 'superseded' || sessionNow() !== flight.session) return { status: 'superseded' }
    if (outcome.status === 'replaced') {
      log.info('session', 'Another person signed in from another tab')
      await onPersonReplaced()
      return outcome
    }
    if (outcome.status === 'renewed') {
      lastRenewedRef.current = { session: flight.session, at: Date.now(), outcome, reconnected: false, stranded: false }
      tokenRef.current = outcome.token
      onRenewed(outcome.token)
      if (system !== null) {
        system.setToken(outcome.token)
        const staleSocket = system.isSocketTokenStale()
        // `credential`: the SDK is about to handshake with this token itself.
        const staleReconnect = staleSocket && reason !== 'credential'
        if (reconnect || staleReconnect || outcome.supersededToken !== null) {
          log.info('conn', 'session renewed — reconnecting the socket', {
            refused: reconnect,
            staleSocket,
            superseded: outcome.supersededToken !== null,
          })
          system.reconnect()
        }
      }
      if (outcome.supersededToken !== null) {
        const ended = await logoutFromHub({
          serverUrl: active.serverUrl,
          token: outcome.supersededToken,
          refreshToken: null,
          everywhere: false,
        })
        log.info('session', 'Moved to a refreshing session', { previousEnded: ended })
      }
      return outcome
    }
    if (outcome.status === 'refused' || (reconnect && outcome.status === 'unavailable')) {
      log.info('session', 'Session ended by the hub — signing out', { status: outcome.status })
      await onSignedOut(active.id)
    } else if (outcome.status === 'failed') {
      log.warn('session', 'Session renewal failed — will retry', { message: outcome.message })
    }
    return outcome
  }, [renewer, sessionNow, onRenewed, onSignedOut, onPersonReplaced])

  const renewSession = useCallback(
    (reason: RenewReason): Promise<RenewOutcome> => {
      const session = sessionNow()
      const last = lastRenewedRef.current
      const straggler = last !== null && last.session === session && Date.now() - last.at < STRAGGLER_WINDOW_MS
      if (reason === 'unauthorized' && straggler) {
        // A late answer to a request sent with the old token — unless the
        // socket itself still carries one: then every call keeps failing.
        // ONE reconnect per renewal: an anonymous handshake can also come from
        // a skewed device clock (a fresh token that looks about to expire), so
        // a further reconnect re-opens it anonymously again — a storm — and
        // signing out would be wrong. Stragglers get the renewal's outcome.
        const system = systemRef.current?.() ?? null
        if (system !== null && system.isSocketTokenStale()) {
          if (!last.reconnected) {
            last.reconnected = true
            log.warn('conn', 'UNAUTHORIZED after a renewal on a socket handshaken with an old token — reconnecting once')
            system.reconnect()
          } else if (!last.stranded) {
            last.stranded = true
            log.warn('conn', 'socket still handshaken without the renewed token — not reconnecting again')
          }
        }
        return Promise.resolve(last.outcome)
      }
      // A renewal that could not settle is not asked again by every poll behind it.
      const cooling = reason === 'unauthorized' && session !== null ? cooldownRef.current.active(session) : null
      if (cooling !== null) return Promise.resolve(cooling)
      if (session === null) return Promise.resolve(UNAVAILABLE)
      const pending = flightRef.current
      if (pending !== null && pending.session === session) {
        if (reason === 'unauthorized') pending.reconnect = true
        return pending.promise
      }
      const flight: RenewalFlight = {
        session,
        reconnect: reason === 'unauthorized',
        promise: Promise.resolve(UNAVAILABLE),
      }
      flight.promise = run(reason, flight)
        .then((outcome) => {
          if (sessionNow() === session) cooldownRef.current.record(session, outcome)
          return outcome
        })
        .finally(() => {
          if (flightRef.current === flight) flightRef.current = null
        })
      flightRef.current = flight
      return flight.promise
    },
    [run, sessionNow],
  )

  const renewRef = useRef(renewSession)
  useEffect(() => {
    renewRef.current = renewSession
  }, [renewSession])

  const refreshCredential = useCallback(async (): Promise<void> => {
    await renewRef.current('credential')
  }, [])

  // Scheduled: before the token expires. A renewed token re-runs this effect;
  // one that could not be renewed is retried.
  const serverId = server?.id ?? null
  useEffect(() => {
    if (serverId === null || token === null) return undefined
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (delay: number): void => {
      timer = setTimeout(() => {
        void renewRef.current('scheduled').then((outcome) => {
          // Only what settled nothing is asked again; every other answer ends this token.
          if (cancelled || (outcome.status !== 'failed' && outcome.status !== 'unavailable')) return
          schedule(refreshDelayMs(token) ?? RETRY_EXPIRED_MS)
        })
      }, delay)
    }
    const delay = refreshDelayMs(token)
    if (delay !== null) schedule(delay)
    // An expired token (installed by a cold start that could not renew it yet) is retried.
    else if (isJwtExpired(token)) schedule(RETRY_EXPIRED_MS)
    return () => {
      cancelled = true
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [serverId, token])

  // Resume: a suspended app ran no timer.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const current = tokenRef.current
      if (state !== 'active' || current === null) return
      if (isJwtExpired(current, Date.now(), RESUME_SKEW_MS)) void renewRef.current('resume')
    })
    return () => subscription.remove()
  }, [])

  // A position report renewed the session while no screen was looking (`background-renewal.ts`).
  useEffect(
    () =>
      onRenewedInBackground(({ serverId: renewedServer, token: renewed }) => {
        // A renewal of this hook that joined it installs the token itself, and knows whether to reconnect.
        if (serverRef.current?.id !== renewedServer || tokenRef.current === null || flightRef.current !== null) return
        const session = sessionNow()
        if (session === null || tokenRef.current === renewed) return
        const outcome: RenewOutcome = { status: 'renewed', token: renewed, refreshToken: null, supersededToken: null }
        lastRenewedRef.current = { session, at: Date.now(), outcome, reconnected: false, stranded: false }
        tokenRef.current = renewed
        onRenewed(renewed)
        const system = systemRef.current?.() ?? null
        system?.setToken(renewed)
        // In the background the socket is closed on purpose; the return opens it with this token.
        if (system !== null && AppState.currentState === 'active' && system.isSocketTokenStale()) system.reconnect()
      }),
    [sessionNow, onRenewed],
  )

  // Web: another tab signed somebody else in. Found out at once, not at the next
  // renewal: until then this tab would write its person's copies over his. Also
  // on the login screen: the ended session's data is still in memory.
  useEffect(() => {
    if (Platform.OS !== 'web' || serverId === null) return undefined
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== sessionTokenKey(serverId) || event.newValue === null) return
      if (!holdsAnothers(serverId, event.newValue)) return
      log.info('session', 'Another person signed in from another tab')
      void onPersonReplaced()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [serverId, holdsAnothers, onPersonReplaced])

  // Every query / mutation answered UNAUTHORIZED.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void renewRef.current('unauthorized')
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  return { renewSession, attachSystem, getLiveToken, refreshCredential }
}
