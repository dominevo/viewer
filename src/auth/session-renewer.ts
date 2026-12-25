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
import { createRetryKeys, sendsRetryKey, type RetryKey, type RetryKeys, type RetryKeyVault } from './retry-key.js'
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
  const { getRetryKey, setRetryKey, clearRetryKey, getRetryKeyMisses, setRetryKeyMisses } = vault
  if (getRetryKey === undefined || setRetryKey === undefined || clearRetryKey === undefined) return null
  if (getRetryKeyMisses === undefined || setRetryKeyMisses === undefined) return null
  return {
    getRetryKey: (serverId) => getRetryKey.call(vault, serverId),
    setRetryKey: (serverId, value) => setRetryKey.call(vault, serverId, value),
    clearRetryKey: (serverId) => clearRetryKey.call(vault, serverId),
    getRetryKeyMisses: (serverId) => getRetryKeyMisses.call(vault, serverId),
    setRetryKeyMisses: (serverId, value) => setRetryKeyMisses.call(vault, serverId, value),
  }
}

/** A renewed session that is only in memory. */
interface Unsaved {
  readonly renewed: Renewed
  /** The refresh token on the disk, which it outranks. */
  readonly onDisk: string | null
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
  const unsaved = new Map<string, Unsaved>()
  /** Late pairs in hand and not stored yet; calling one does it, once. */
  const landings = new Map<string, () => Promise<void>>()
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
  const retryKeys = retryVault === null ? null : createRetryKeys(retryVault)

  /** The key to send with this token, stored first: a sign-out waits for that write like for any other. */
  const retryKeyOf = async (keys: RetryKeys, serverId: string, refreshToken: string, stale: () => boolean): Promise<RetryKey> => {
    const made = keys.keyFor(serverId, refreshToken, stale)
    const write = made.then(() => undefined)
    writing.set(serverId, write)
    try {
      return await made
    } finally {
      if (writing.get(serverId) === write) writing.delete(serverId)
    }
  }

  /** The refresh token to present: a rotation the vault refused outranks the vault's copy. */
  const heldToken = (serverId: string): string | null | Promise<string | null> => {
    const pair = unsaved.get(serverId)
    return pair === undefined ? deps.vault.getRefreshToken(serverId) : (pair.renewed.refreshToken ?? pair.onDisk)
  }

  /** Into the vault, answering true; when it refuses, into memory. */
  const keep = async (serverId: string, renewed: Renewed, onDisk: string | null, stale: () => boolean): Promise<boolean> => {
    written.set(serverId, (written.get(serverId) ?? 0) + 1)
    // A renewal that did not rotate the refresh token must not wipe the one held.
    const stored = deps.vault.setSession(serverId, {
      token: renewed.token,
      refresh: renewed.refreshToken === null ? { kind: 'keep' } : { kind: 'replace', token: renewed.refreshToken },
    })
    // Part of the same write: a later one would take the key of the next refresh.
    const write = retryKeys === null || renewed.refreshToken === null ? stored : stored.then(() => retryKeys.drop(serverId))
    writing.set(serverId, write)
    try {
      await write
      unsaved.delete(serverId)
      return true
    } catch (err) {
      if (!stale()) unsaved.set(serverId, { renewed, onDisk })
      log.warn('session', 'Renewed session could not be stored', {
        message: err instanceof Error ? err.message : String(err),
      })
      return false
    } finally {
      if (writing.get(serverId) === write) writing.delete(serverId)
    }
  }

  /** Whether the pair that is only in memory reached the vault after all. */
  const storeUnsaved = async (serverId: string, stale: () => boolean): Promise<boolean> => {
    const pair = unsaved.get(serverId)
    if (pair === undefined) return true
    const onDisk = await deps.vault.getRefreshToken(serverId)
    if (stale()) return false
    // In a browser another tab may have signed out or stored a session since: not to be written over with this one.
    if (onDisk === null && crossTab()) return false
    if (onDisk !== null && onDisk !== pair.onDisk && onDisk !== pair.renewed.refreshToken) return false
    return keep(serverId, pair.renewed, pair.onDisk, stale)
  }

  const keepLate = async (serverId: string, renewed: Renewed, presented: string | null, stale: () => boolean): Promise<void> => {
    const dropped = (why: string): void => log.warn('session', 'A renewal answered after its time limit and was dropped', { why })
    const before = written.get(serverId)
    const held = await heldToken(serverId)
    if (stale()) return dropped('the session ended')
    if (written.get(serverId) !== before) return dropped('a newer session was stored')
    // On a phone only this process writes the slot, and it did not: nothing there means it could not be read.
    const unreadable = held === null && !crossTab()
    if (held !== presented && !unreadable) return dropped('another refresh token is held')
    if (await keep(serverId, renewed, unsaved.get(serverId)?.onDisk ?? presented, stale)) log.info('session', 'A renewal answered after its time limit: its session is kept')
  }

  /** A late pair arrived. From here on it is in hand: the next refresh stores it before it reads a token. */
  const land = (serverId: string, renewed: Renewed, presented: string | null, stale: () => boolean): void => {
    let landed: Promise<void> | null = null
    const landing = (): Promise<void> =>
      (landed ??= keepLate(serverId, renewed, presented, stale)
        .catch((err: unknown) =>
          log.warn('session', 'A late renewal could not be kept', { message: err instanceof Error ? err.message : String(err) }),
        )
        .finally(() => {
          if (landings.get(serverId) === landing) landings.delete(serverId)
        }))
    landings.set(serverId, landing)
    if (!crossTab()) void landing()
    else void withLock(`dominevo-session-renew:${serverId}`, landing).catch(() => landing())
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
    // A late pair in hand goes to the disk first. Here, not after us: in a browser it waits for the lock we hold.
    const landing = landings.get(serverId)
    if (landing !== undefined) await landing()
    const onlyInMemory = unsaved.has(serverId) && !(await storeUnsaved(serverId, stale))
    const refreshToken = await heldToken(serverId)
    // Signed out while the token was being read: it must not be spent.
    if (stale()) return SUPERSEDED
    // While a newer token is only in memory, the slot stays with the one a restart would find on the disk.
    const retryKey: RetryKey =
      retryKeys === null || refreshToken === null || onlyInMemory || !sendsRetryKey(serverId)
        ? { kind: 'none' }
        : await retryKeyOf(retryKeys, serverId, refreshToken, stale)
    if (stale()) return SUPERSEDED
    if (retryKey.kind === 'unreadable') return { status: 'failed', message: 'the retry key cannot be read now' } // i18n-ok: logged diagnostic, never shown
    const { background, ...input } = request
    const onLate = (renewed: Renewed): void => land(serverId, renewed, refreshToken, stale)
    const answered = await renew({ ...input, refreshToken, ...(retryKey.kind === 'key' ? { retryKey: retryKey.key } : {}), onLate, signal: control.signal })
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
    if (outcome.status === 'refused') {
      const held = await heldToken(serverId)
      // Another one took its place meanwhile: the hub said nothing about the session that has it.
      if (held !== null && held !== refreshToken) return { status: 'failed', message: 'refused for a token that is not held any more' } // i18n-ok: logged diagnostic, never shown
    }
    if (outcome.status !== 'renewed') return outcome
    // Only a refresh of a certificate-bound session says anything good about the credential.
    if (hasCredentialClaim(request.currentToken)) deps.onDeviceAnswer?.(serverId, request.serverUrl, { kind: 'success' })
    await keep(serverId, outcome, unsaved.get(serverId)?.onDisk ?? refreshToken, stale)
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
      retryKeys?.forget(serverId)
      // A failed write is logged where it was made; here only its end matters.
      await writing.get(serverId)?.catch(() => undefined)
    },
    generation: generationOf,
  }
}
