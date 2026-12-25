/**
 * The one place a session is renewed and its new credentials are kept.
 *
 * Four rules a scattered caller would break; the first three are a refreshing
 * session's (D812):
 *
 *  - **Single flight, per server.** The scheduled renewal, a query answered
 *    UNAUTHORIZED and a resume can all ask at once. Two concurrent refreshes
 *    with the same token would rotate it twice — the second presenting a
 *    token the first already rotated out. Concurrent callers share one call.
 *  - **The rotated token is never lost.** It is written to the vault before
 *    anyone hears "renewed"; when that write fails (a locked keychain), it is
 *    still remembered in memory and used next time, because the token on disk
 *    is the dead one.
 *  - **Nor one that arrives late.** A refresh nobody waits for any more is kept when it answers after all, unless the
 *    session or its stored token changed. The next refresh ends it first: two under way would rotate each other out.
 *  - **A renewal belongs to the session it left from.** One that answers after
 *    a sign-out or a new sign-in is `superseded`: nothing is stored, and its
 *    caller neither installs a token nor signs anybody out (planning#1558).
 *
 * The refresh token is read at call time, never held by a caller: another tab
 * of the hub-served viewer may have rotated it since.
 */
import { Platform } from 'react-native'
import { log } from '../lib/logger.js'
import type { SessionWrite } from '../connection/server-store.js'
import { dropRetryKey, retryKeyFor, sendsRetryKey, type RetryKeyVault } from './retry-key.js'
import { hasCredentialClaim, isJwtExpired, isOtherTokenUser } from './session-token.js'
import { guardRefusal, type VerifyHub } from './guard-refusal.js'
import { renewSession, type Renewed, type RenewInput, type RenewOutcome } from './refresh-session.js'

/** Where a server's credentials live (the `ServerStore` fits). */
export interface SessionVault extends Partial<RetryKeyVault> {
  /** The stored access token; lets a tab adopt a renewal another tab stored. */
  getToken?(serverId: string): Promise<string | null>
  getRefreshToken(serverId: string): Promise<string | null>
  setSession(serverId: string, write: SessionWrite): Promise<void>
}

export type RenewRequest = Omit<RenewInput, 'refreshToken' | 'retryKey' | 'onLate' | 'signal'> & {
  /** Nobody is there to react to the answer (`background-renewal.ts`): it may end nothing. */
  readonly background?: true
}

export interface SessionRenewer {
  renew(serverId: string, request: RenewRequest): Promise<RenewOutcome>
  /**
   * The session of this server ends here (a sign-out, a removal, a new sign-in):
   * drop what is held for it, and let nothing still in flight land. Await it
   * BEFORE clearing or replacing the stored session: it waits for a write that
   * is already under way.
   */
  forget(serverId: string): Promise<void>
  /** Moves with every {@link forget}: the same number is the same session. */
  generation(serverId: string): number
}

/** What a refresh said about the device certificate behind a session (D855 §7). */
export type DeviceRefreshAnswer =
  | { readonly kind: 'success' }
  | { readonly kind: 'refusal'; readonly reason: string }

export interface SessionRenewerDeps {
  readonly vault: SessionVault
  /** Told about every refresh that answered for or against a device credential. */
  readonly onDeviceAnswer?: (serverId: string, serverUrl: string, answer: DeviceRefreshAnswer) => void
  /**
   * The vault is shared with other tabs (web: localStorage). The hub honours a
   * rotated-out refresh token for 30 s, then REVOKES the session — two tabs
   * refreshing with the same token would sign the user out everywhere. So a
   * renewal runs under a cross-tab lock and, once it holds it, adopts a newer
   * live token another tab stored instead of rotating again.
   */
  readonly crossTab?: boolean
  /** The cross-tab lock; default `navigator.locks.request` when the browser has it. */
  readonly withLock?: <T>(name: string, fn: () => Promise<T>) => Promise<T>
  /** Whether an address that refused is the hub; when given, a refusal from anything else is a transient failure. */
  readonly verifyHub?: VerifyHub
  /** Injected for tests. */
  readonly renew?: (input: RenewInput) => Promise<RenewOutcome>
}

/** The vault's slot for retry keys; `null` for one that has none. */
function retryVaultOf(vault: SessionVault): RetryKeyVault | null {
  const { getRetryKey, setRetryKey, clearRetryKey } = vault
  if (getRetryKey === undefined || setRetryKey === undefined || clearRetryKey === undefined) return null
  return {
    getRetryKey: (serverId) => getRetryKey.call(vault, serverId),
    setRetryKey: (serverId, value) => setRetryKey.call(vault, serverId, value),
    clearRetryKey: (serverId) => clearRetryKey.call(vault, serverId),
  }
}

/** One renewal and who shares it. */
interface Flight {
  readonly serverUrl: string
  promise: Promise<RenewOutcome>
  /** The opened app is among them. */
  app: boolean
  /** The certificate refusal it got, until it is counted. */
  refusal: string | null
}

const SUPERSEDED: RenewOutcome = { status: 'superseded' }

/** `navigator.locks` when the browser has it; else no lock (the adopt-stored re-read alone). */
function browserLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks === undefined ? fn() : locks.request(name, fn)
}

export function createSessionRenewer(deps: SessionRenewerDeps): SessionRenewer {
  const base = deps.renew ?? renewSession
  const renew = deps.verifyHub === undefined ? base : guardRefusal(base, deps.verifyHub)
  const inflight = new Map<string, Flight>()
  /** Ends the last refresh of a server, which may still be answered although nobody waits for it. */
  const lastRefresh = new Map<string, AbortController>()
  /** Rotations the vault refused to store; they outrank the vault's copy. */
  const unsaved = new Map<string, string | null>()
  /** Which session of a server a renewal was started for (see {@link SessionRenewer.generation}). */
  const generations = new Map<string, number>()
  const generationOf = (serverId: string): number => generations.get(serverId) ?? 0
  /** Vault writes under way: a sign-out clears the slot only after them. */
  const writing = new Map<string, Promise<void>>()
  /** Moves with every write: a late answer must not land over a newer one. */
  const written = new Map<string, number>()

  const crossTab = (): boolean => deps.crossTab ?? Platform.OS === 'web'
  const withLock = deps.withLock ?? browserLock

  /** A live token another tab stored since this tab's `currentToken`: use it, rotate nothing. */
  const adoptStored = async (serverId: string, request: RenewRequest): Promise<RenewOutcome | null> => {
    if (!crossTab() || deps.vault.getToken === undefined) return null
    const stored = await deps.vault.getToken(serverId)
    if (stored === null) return null
    const otherPerson = isOtherTokenUser(request.currentToken, stored)
    // A rotation this tab could not store is the previous person's: worthless now.
    if (otherPerson) unsaved.delete(serverId)
    if (unsaved.has(serverId) || stored === request.currentToken || isJwtExpired(stored)) return null
    if (otherPerson) return { status: 'replaced', token: stored }
    const refreshToken = await deps.vault.getRefreshToken(serverId)
    log.info('session', 'Adopted a session another tab renewed')
    return { status: 'renewed', token: stored, refreshToken, supersededToken: null }
  }

  /** Said of this session's own certificate. In the background nobody counts it: the app asks again, or joined. */
  const countRefusal = (serverId: string, flight: Flight): void => {
    if (flight.refusal === null || !flight.app) return
    const reason = flight.refusal
    flight.refusal = null
    deps.onDeviceAnswer?.(serverId, flight.serverUrl, { kind: 'refusal', reason })
  }

  const retryVault = retryVaultOf(deps.vault)

  /** The key to send with this token, stored first: a sign-out waits for that write like for any other. */
  const retryKeyOf = async (vault: RetryKeyVault, serverId: string, refreshToken: string, stale: () => boolean): Promise<string | null> => {
    const made = retryKeyFor(vault, serverId, refreshToken, stale)
    const write = made.then(() => undefined)
    writing.set(serverId, write)
    try {
      return await made
    } finally {
      if (writing.get(serverId) === write) writing.delete(serverId)
    }
  }

  /** The refresh token to present: a rotation the vault refused outranks the vault's copy. */
  const heldToken = (serverId: string): string | null | Promise<string | null> =>
    unsaved.has(serverId) ? (unsaved.get(serverId) ?? null) : deps.vault.getRefreshToken(serverId)

  /** Into the vault; when it refuses, into memory. */
  const keep = async (serverId: string, renewed: Renewed, presented: string | null, stale: () => boolean): Promise<void> => {
    written.set(serverId, (written.get(serverId) ?? 0) + 1)
    // A renewal that did not rotate the refresh token must not wipe the one held.
    const stored = deps.vault.setSession(serverId, {
      token: renewed.token,
      refresh: renewed.refreshToken === null ? { kind: 'keep' } : { kind: 'replace', token: renewed.refreshToken },
    })
    // Part of the same write: a later one would take the key of the next refresh.
    const write = retryVault === null || renewed.refreshToken === null ? stored : stored.then(() => dropRetryKey(retryVault, serverId))
    writing.set(serverId, write)
    try {
      await write
      unsaved.delete(serverId)
    } catch (err) {
      if (!stale()) unsaved.set(serverId, renewed.refreshToken ?? presented)
      log.warn('session', 'Renewed session could not be stored', {
        message: err instanceof Error ? err.message : String(err),
      })
    } finally {
      if (writing.get(serverId) === write) writing.delete(serverId)
    }
  }

  const keepLate = async (serverId: string, renewed: Renewed, presented: string | null, unwanted: () => boolean): Promise<void> => {
    const before = written.get(serverId)
    const held = await heldToken(serverId)
    if (unwanted() || written.get(serverId) !== before || held !== presented) return
    await keep(serverId, renewed, presented, unwanted)
    log.info('session', 'A renewal answered after its time limit: its session is kept')
  }

  const run = async (serverId: string, request: RenewRequest, flight: Flight): Promise<RenewOutcome> => {
    const startedAs = generationOf(serverId)
    const stale = (): boolean => generationOf(serverId) !== startedAs
    const outcome = crossTab()
      ? await withLock(`dominevo-session-renew:${serverId}`, async () => {
          const adopted = await adoptStored(serverId, request)
          return adopted ?? refresh(serverId, request, stale, flight)
        })
      : await refresh(serverId, request, stale, flight)
    if (stale()) return SUPERSEDED
    // Renewed with another person's stored refresh token: the session is his.
    return outcome.status === 'renewed' && isOtherTokenUser(request.currentToken, outcome.token)
      ? { status: 'replaced', token: outcome.token }
      : outcome
  }

  /** The token of another person who signed in from another tab since this renewal left. */
  const signedInMeanwhile = async (serverId: string, own: string): Promise<string | null> => {
    if (!crossTab() || deps.vault.getToken === undefined) return null
    const stored = await deps.vault.getToken(serverId)
    return stored !== null && isOtherTokenUser(own, stored) ? stored : null
  }

  const refresh = async (serverId: string, request: RenewRequest, stale: () => boolean, flight: Flight): Promise<RenewOutcome> => {
    lastRefresh.get(serverId)?.abort()
    const control = new AbortController()
    lastRefresh.set(serverId, control)
    // A late pair may be on its way to the disk.
    const late = writing.get(serverId)
    if (late !== undefined) await late.catch(() => undefined)
    const refreshToken = await heldToken(serverId)
    // Signed out while the token was being read: it must not be spent.
    if (stale()) return SUPERSEDED
    const retryKey = retryVault === null || refreshToken === null || !sendsRetryKey(serverId) ? null : await retryKeyOf(retryVault, serverId, refreshToken, stale)
    if (stale()) return SUPERSEDED
    const { background, ...input } = request
    const onLate = (renewed: Renewed): void => {
      const late = (): Promise<void> => keepLate(serverId, renewed, refreshToken, () => stale() || control.signal.aborted)
      const kept = crossTab() ? withLock(`dominevo-session-renew:${serverId}`, late) : late()
      void kept.catch((err: unknown) =>
        log.warn('session', 'A late renewal could not be kept', { message: err instanceof Error ? err.message : String(err) }),
      )
    }
    const answered = await renew({ ...input, refreshToken, ...(retryKey === null ? {} : { retryKey }), onLate, signal: control.signal })
    // "Nothing to renew with" is said of the caller's means, and the app would take it for the end of the session.
    const outcome: RenewOutcome =
      background === true && answered.status === 'unavailable'
        ? { status: 'failed', message: 'nothing to renew with in the background' } // i18n-ok: logged diagnostic, never shown
        : answered
    // Whatever the hub answered: a refusal too would have the caller clear HIS session.
    const own = outcome.status === 'renewed' ? outcome.token : request.currentToken
    const other = await signedInMeanwhile(serverId, own)
    if (stale()) return SUPERSEDED
    // Said of this session's own certificate, whoever is signed in by now.
    if (outcome.status === 'refused' && outcome.deviceRefusal !== undefined) {
      flight.refusal = outcome.deviceRefusal
      countRefusal(serverId, flight)
    }
    if (other !== null) return { status: 'replaced', token: other }
    if (outcome.status !== 'renewed') return outcome
    // Only a refresh of a certificate-bound session says anything good about the credential.
    if (hasCredentialClaim(request.currentToken)) deps.onDeviceAnswer?.(serverId, request.serverUrl, { kind: 'success' })
    await keep(serverId, outcome, refreshToken, stale)
    return outcome
  }

  return {
    renew: (serverId, request) => {
      const pending = inflight.get(serverId)
      if (pending !== undefined) {
        if (request.background !== true) {
          pending.app = true
          countRefusal(serverId, pending)
        }
        return pending.promise
      }
      const flight: Flight = { serverUrl: request.serverUrl, promise: Promise.resolve(SUPERSEDED), app: request.background !== true, refusal: null }
      flight.promise = run(serverId, request, flight).finally(() => {
        // The next session may already have a renewal of its own here.
        if (inflight.get(serverId) === flight) inflight.delete(serverId)
      })
      inflight.set(serverId, flight)
      return flight.promise
    },
    forget: async (serverId) => {
      generations.set(serverId, generationOf(serverId) + 1)
      inflight.delete(serverId)
      unsaved.delete(serverId)
      // A failed write is logged where it was made; here only its end matters.
      await writing.get(serverId)?.catch(() => undefined)
    },
    generation: generationOf,
  }
}
