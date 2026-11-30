/**
 * Sign-in from a viewer served from a FOREIGN origin (the hosted PWA, or any
 * origin that is not the hub's own).
 *
 * A passkey belongs to the hub's hostname, so a page on another origin cannot
 * complete the hub's second factor. The operator types only the hub URL; the
 * hub's own sign-in page opens on the hub's domain (a popup, or this tab when
 * popups are blocked), and the viewer exchanges the one-shot code it brings
 * back for a refreshable session, bound by PKCE S256 and a `state`.
 *
 * Pure decisions and the wire exchange live here, so the refusals are
 * specified without a browser. The window handling is `web-handoff-window.ts`.
 */
import { createPkcePair, type PkcePair, type PkcePrimitives } from '../device-cert/pkce.js'
import { redeemBoundHandoffCode } from '../device-cert/app-login-handoff.js'
import type { FetchLike } from './hub-auth-wire.js'
import { type AppLocale } from '../../shared/app-locales.js'

/** The path the hub redirects back to — exactly `<origin>/auth/callback`. */
export const WEB_CALLBACK_PATH = '/auth/callback'
export const WEB_SIGNIN_PATH = '/auth/app/signin'

/** True when this page is NOT served from the hub it would sign in to. An unparsable hub URL counts as foreign (nothing to compare). */
export function isForeignOrigin(pageOrigin: string, hubUrl: string): boolean {
  try {
    return new URL(hubUrl).origin !== pageOrigin
  } catch {
    return true
  }
}

/** `redirect` as the hub validates it: the origin plus the callback path, no query, no trailing slash. */
export function webCallbackUrl(pageOrigin: string): string {
  return `${pageOrigin.replace(/\/+$/, '')}${WEB_CALLBACK_PATH}`
}

export function buildWebSigninUrl(input: {
  readonly hubUrl: string
  readonly pageOrigin: string
  readonly pkce: Pick<PkcePair, 'codeChallenge' | 'state'>
  readonly lang?: AppLocale
}): string {
  const query = new URLSearchParams({
    code_challenge: input.pkce.codeChallenge,
    code_challenge_method: 'S256',
    state: input.pkce.state,
    purpose: 'new-session',
    redirect: webCallbackUrl(input.pageOrigin),
  })
  if (input.lang !== undefined) query.set('lang', input.lang)
  return `${input.hubUrl.replace(/\/+$/, '')}${WEB_SIGNIN_PATH}?${query.toString()}`
}

/** Browser randomness and SHA-256 — no dependency. */
export const webPkcePrimitives: PkcePrimitives = {
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
  sha256: async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))),
}

/**
 * What one run remembers until its callback. Kept in a storage SHARED by every
 * same-origin window (localStorage) and keyed by its `state`: the callback may
 * land in the popup, in a tab (popup blocked), or in a popup whose opener the
 * hub's COOP severed, and a sessionStorage copy taken at `window.open` time is
 * not visible to all three. Single use (`takePending` deletes on read) and
 * short-lived (`PENDING_TTL_MS`); never the session itself.
 */
export interface PendingWebHandoff {
  readonly state: string
  readonly codeVerifier: string
  readonly hubUrl: string
}

export const PENDING_PREFIX = 'dominevo:web-handoff:'
/** The hub's code lives 60 s; a person finishing a sign-in page can take minutes. */
export const PENDING_TTL_MS = 5 * 60_000

export interface PendingStorage {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

interface StoredPending extends PendingWebHandoff {
  readonly expiresAt: number
}

function parseStored(raw: string | null): StoredPending | null {
  if (raw === null) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const { state, codeVerifier, hubUrl, expiresAt } = value as Record<string, unknown>
    if (typeof state !== 'string' || typeof codeVerifier !== 'string' || typeof hubUrl !== 'string') return null
    if (typeof expiresAt !== 'number') return null
    return { state, codeVerifier, hubUrl, expiresAt }
  } catch {
    return null
  }
}

/** Drop entries nobody came back for. */
function sweepExpired(storage: PendingStorage, now: number): void {
  const stale: string[] = []
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i)
    if (key === null || !key.startsWith(PENDING_PREFIX)) continue
    const stored = parseStored(storage.getItem(key))
    if (stored === null || stored.expiresAt <= now) stale.push(key)
  }
  for (const key of stale) storage.removeItem(key)
}

export function savePending(storage: PendingStorage, pending: PendingWebHandoff, now: number = Date.now()): void {
  sweepExpired(storage, now)
  const stored: StoredPending = { ...pending, expiresAt: now + PENDING_TTL_MS }
  storage.setItem(`${PENDING_PREFIX}${pending.state}`, JSON.stringify(stored))
}

/** Read AND delete: an entry is redeemed once, whatever comes of it. `null` when absent, expired or malformed. */
export function takePending(storage: PendingStorage, state: string, now: number = Date.now()): PendingWebHandoff | null {
  const key = `${PENDING_PREFIX}${state}`
  const stored = parseStored(storage.getItem(key))
  storage.removeItem(key)
  if (stored === null || stored.expiresAt <= now || stored.state !== state) return null
  return { state: stored.state, codeVerifier: stored.codeVerifier, hubUrl: stored.hubUrl }
}

export function discardPending(storage: PendingStorage, state: string): void {
  storage.removeItem(`${PENDING_PREFIX}${state}`)
}

/** A fresh PKCE pair and the URL to open for it. */
export async function createWebHandoff(input: {
  readonly hubUrl: string
  readonly pageOrigin: string
  readonly lang?: AppLocale
  readonly primitives?: PkcePrimitives
}): Promise<{ readonly url: string; readonly pkce: PkcePair }> {
  const pkce = await createPkcePair(input.primitives ?? webPkcePrimitives)
  const url = buildWebSigninUrl({
    hubUrl: input.hubUrl,
    pageOrigin: input.pageOrigin,
    pkce,
    ...(input.lang !== undefined ? { lang: input.lang } : {}),
  })
  return { url, pkce }
}

/**
 * Why a web sign-in did not finish. `bad-redirect` and `cancelled` come from the
 * hub's page; `expired` and `wrong-verifier` from the exchange; `state-mismatch`
 * from our own check, before anything is sent.
 */
export const WEB_HANDOFF_ERRORS = [
  'cancelled',
  'bad-redirect',
  'expired',
  'wrong-verifier',
  'state-mismatch',
  'too-many-attempts',
  'unreachable',
  'failed',
] as const
export type WebHandoffError = (typeof WEB_HANDOFF_ERRORS)[number]

export function webHandoffErrorKey(code: WebHandoffError): string {
  return `v2.login.webError.${code}`
}

export type WebCallback =
  | { readonly status: 'code'; readonly code: string }
  | { readonly status: 'error'; readonly error: WebHandoffError }

/** Hub-side codes the callback may carry, mapped to ours; anything else is `failed`. */
function callbackError(raw: string): WebHandoffError {
  if (raw === 'cancelled') return 'cancelled'
  if (raw === 'too-many-attempts') return 'too-many-attempts'
  if (raw.startsWith('bad-')) return 'bad-redirect'
  return 'failed'
}

/**
 * Read `?code=…&state=…` or `?error=…&state=…`. The state is checked FIRST: a
 * callback that does not carry the state this run sent is never acted on, error
 * or not. (A refusal the hub sends before it could validate the request carries
 * no state; that is accepted for errors only.)
 */
export function parseWebCallback(search: string, expectedState: string): WebCallback {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search)
  const state = params.get('state')
  const error = params.get('error')
  if (error !== null && error.length > 0) {
    if (state !== null && state !== expectedState) return { status: 'error', error: 'state-mismatch' }
    return { status: 'error', error: callbackError(error) }
  }
  if (state !== expectedState) return { status: 'error', error: 'state-mismatch' }
  const code = params.get('code')
  return code !== null && code.length > 0 ? { status: 'code', code } : { status: 'error', error: 'failed' }
}

export type WebExchange =
  | { readonly status: 'ok'; readonly token: string; readonly refreshToken: string | null }
  | { readonly status: 'error'; readonly error: WebHandoffError }

/**
 * Redeem the code for the session. The hub answers one refusal for a used,
 * expired or foreign code, so a refusal is `expired` (the code lives 60 s and
 * is single use) when we hold the verifier, and `wrong-verifier` when this page
 * has none to present (another tab or browser started the sign-in).
 */
export async function exchangeWebCode(
  pending: PendingWebHandoff | null,
  callback: { readonly code: string; readonly state: string },
  fetchFn?: FetchLike,
): Promise<WebExchange> {
  if (pending === null) return { status: 'error', error: 'wrong-verifier' }
  if (callback.state !== pending.state) return { status: 'error', error: 'state-mismatch' }
  const outcome = await redeemBoundHandoffCode(
    pending.hubUrl,
    { code: callback.code, codeVerifier: pending.codeVerifier, state: pending.state },
    fetchFn,
  )
  if (outcome.status === 'ok') return { status: 'ok', token: outcome.token, refreshToken: outcome.refreshToken }
  if (outcome.status === 'unauthorized') return { status: 'error', error: 'expired' }
  return { status: 'error', error: 'unreachable' }
}
