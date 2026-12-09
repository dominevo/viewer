/**
 * Sign-in inside the desktop shell (the Electron app that bundles this web build).
 *
 * The page is served from the shell's own origin, so the web popup handoff
 * (src/auth/web-handoff.ts) cannot work and the hub refuses a web redirect
 * (`bad-redirect`). The shell exposes a bridge instead: `prepareHub` makes the
 * hub reachable, `openAuthSession` runs the hub's app flow in a shell window
 * until it returns to the app callback — the same PKCE-bound flow the native
 * app runs, redeemed the same way. Pure decisions live here, the screen wires them.
 */
import { VIEWER_BRIDGE_GLOBAL, type DesktopViewerBridge } from '@dominevo/types/client'
import { APP_SCHEME, HANDOFF_CALLBACK_PATH } from './handoff.js'
import {
  appFlowErrorCode,
  parseHandoffCallback,
  type AppFlowErrorCode,
  type AppLang,
} from '../device-cert/app-login-handoff.js'
import { createPkcePair, type PkcePrimitives } from '../device-cert/pkce.js'

/** The callback the hub's app flow allowlists (`APP_AUTH_CALLBACK_URLS`); never the viewer's own scheme. */
export const DESKTOP_AUTH_CALLBACK = `${APP_SCHEME}://${HANDOFF_CALLBACK_PATH}`

/** The hub's dedicated app sign-in page. */
export const DESKTOP_SIGNIN_PATH = '/auth/app/signin'

export interface DesktopSigninLog {
  info(scope: string, message: string, data?: Record<string, unknown>): void
  warn(scope: string, message: string, data?: Record<string, unknown>): void
}

/** True for a value that carries the two bridge methods the sign-in needs. */
function isDesktopBridge(value: unknown): value is DesktopViewerBridge {
  return (
    typeof value === 'object' &&
    value !== null &&
    'prepareHub' in value &&
    typeof value.prepareHub === 'function' &&
    'openAuthSession' in value &&
    typeof value.openAuthSession === 'function'
  )
}

/** The desktop shell's bridge on `host` (the window), or null in a plain browser. */
export function findDesktopBridge(host: object | undefined): DesktopViewerBridge | null {
  if (host === undefined || !(VIEWER_BRIDGE_GLOBAL in host)) return null
  const candidate: unknown = Reflect.get(host, VIEWER_BRIDGE_GLOBAL)
  return isDesktopBridge(candidate) ? candidate : null
}

/** The start URL the shell window opens: the hub's app sign-in bound to this run by PKCE S256 and `state`. */
export function buildDesktopSigninUrl(input: {
  readonly hubUrl: string
  readonly codeChallenge: string
  readonly state: string
  readonly lang?: AppLang
}): string {
  const query = new URLSearchParams({
    code_challenge: input.codeChallenge,
    code_challenge_method: 'S256',
    state: input.state,
    purpose: 'new-session',
    redirect: DESKTOP_AUTH_CALLBACK,
  })
  if (input.lang !== undefined) query.set('lang', input.lang)
  return `${input.hubUrl.replace(/\/+$/, '')}${DESKTOP_SIGNIN_PATH}?${query.toString()}`
}

export type DesktopSigninOutcome =
  | { readonly status: 'code'; readonly code: string; readonly codeVerifier: string; readonly state: string }
  | { readonly status: 'cancelled' }
  | { readonly status: 'error'; readonly code: AppFlowErrorCode }
  | { readonly status: 'failed'; readonly reason: string }
  /** The person closed or refused the shell's trust dialog for the hub's certificate. */
  | { readonly status: 'hub-declined'; readonly origin: string }
  /** A certificate pin the shell holds no longer matches the hub (a reinstalled hub): only forgetting it can recover. */
  | { readonly status: 'pin-mismatch'; readonly origin: string }

export interface DesktopSigninDeps {
  readonly bridge: DesktopViewerBridge
  readonly pkce: PkcePrimitives
  readonly log: DesktopSigninLog
  readonly lang?: AppLang
}

/**
 * The origin of a `pin-mismatch` answer, else null. The status is newer than the installed bridge
 * types, so the answer is read as untrusted data rather than through the typed union.
 */
export function pinMismatchOrigin(prepared: unknown): string | null {
  if (typeof prepared !== 'object' || prepared === null) return null
  if (Reflect.get(prepared, 'status') !== 'pin-mismatch') return null
  const origin: unknown = Reflect.get(prepared, 'origin')
  return typeof origin === 'string' ? origin : null
}

/**
 * One desktop sign-in leg: prepare the hub, open the auth session, check the callback.
 * Returns the code and the verifier it must be redeemed with; redeeming is the caller's.
 */
export async function runDesktopSignin(deps: DesktopSigninDeps, hubUrl: string): Promise<DesktopSigninOutcome> {
  const { bridge, log } = deps
  const prepared = await bridge.prepareHub(hubUrl)
  const mismatchOrigin = pinMismatchOrigin(prepared)
  if (mismatchOrigin !== null) {
    log.warn('login', 'Desktop sign-in: hub certificate pin mismatch', { origin: mismatchOrigin })
    return { status: 'pin-mismatch', origin: mismatchOrigin }
  }
  if (prepared.status === 'declined') {
    log.warn('login', 'Desktop sign-in: hub certificate declined', { origin: prepared.origin })
    return { status: 'hub-declined', origin: prepared.origin }
  }
  if (prepared.status !== 'ready') {
    log.warn('login', 'Desktop sign-in: hub not ready', { status: prepared.status })
    return { status: 'failed', reason: `hub-${prepared.status}` }
  }
  const pkce = await createPkcePair(deps.pkce)
  const startUrl = buildDesktopSigninUrl({
    // The shell prepared this origin; the session opens on exactly it.
    hubUrl: prepared.origin,
    codeChallenge: pkce.codeChallenge,
    state: pkce.state,
    ...(deps.lang === undefined ? {} : { lang: deps.lang }),
  })
  const result = await bridge.openAuthSession(startUrl)
  if (result.status === 'cancelled') {
    log.info('login', 'Desktop sign-in cancelled')
    return { status: 'cancelled' }
  }
  if (result.status === 'failed') {
    log.warn('login', 'Desktop sign-in window failed', { reason: result.reason })
    return { status: 'failed', reason: result.reason }
  }
  const parsed = parseHandoffCallback(result.callbackUrl, DESKTOP_AUTH_CALLBACK, pkce.state)
  if (parsed.status === 'cancelled') return { status: 'cancelled' }
  if (parsed.status === 'error') {
    log.warn('login', 'Desktop sign-in refused by hub', { code: appFlowErrorCode(parsed.code) })
    return { status: 'error', code: parsed.code }
  }
  if (parsed.status === 'refused') {
    log.warn('login', 'Desktop sign-in callback refused', { reason: parsed.reason })
    return { status: 'failed', reason: parsed.reason }
  }
  log.info('login', 'Desktop sign-in completed')
  return { status: 'code', code: parsed.code, codeVerifier: pkce.codeVerifier, state: pkce.state }
}

/** What a cancellable sign-in settles with: the leg's outcome, or `abandoned` when the person cancelled first. */
export type CancellableSigninOutcome = DesktopSigninOutcome | { readonly status: 'abandoned' }

export interface DesktopSigninHandle {
  readonly result: Promise<CancellableSigninOutcome>
  /**
   * Stops waiting at once and asks the shell to close its window; a late answer is ignored. On a shell
   * without `cancelAuthSession` the window stays open: the screen only stops waiting for it.
   */
  readonly cancel: () => void
}

/** The shell's `cancelAuthSession`, or null for a shell that lacks it (feature-detected like `openAuthSession`). */
function cancelMethod(bridge: DesktopViewerBridge): (() => unknown) | null {
  const method: unknown = Reflect.get(bridge, 'cancelAuthSession')
  return typeof method === 'function' ? () => Reflect.apply(method, bridge, []) : null
}

/**
 * `runDesktopSignin` that the person can walk away from. `cancel()` resolves `result` with
 * `abandoned` immediately — whether or not the shell can close its window — and whatever the
 * abandoned run settles with afterwards is dropped.
 */
export function startDesktopSignin(deps: DesktopSigninDeps, hubUrl: string): DesktopSigninHandle {
  let abandon: (outcome: CancellableSigninOutcome) => void = () => undefined
  const abandoned = new Promise<CancellableSigninOutcome>((resolve) => {
    abandon = resolve
  })
  const run: Promise<CancellableSigninOutcome> = runDesktopSignin(deps, hubUrl)
  const result = Promise.race([run, abandoned])
  // A late rejection of the abandoned run must not surface as unhandled.
  run.catch(() => undefined)
  let cancelled = false
  const cancel = (): void => {
    if (cancelled) return
    cancelled = true
    abandon({ status: 'abandoned' })
    const close = cancelMethod(deps.bridge)
    if (close === null) return
    try {
      Promise.resolve(close()).catch((err: unknown) => {
        deps.log.warn('login', 'Desktop sign-in window could not be closed', { message: err instanceof Error ? err.message : String(err) })
      })
    } catch (err) {
      deps.log.warn('login', 'Desktop sign-in window could not be closed', { message: err instanceof Error ? err.message : String(err) })
    }
  }
  return { result, cancel }
}

/** The login-screen message key for a `failed` outcome: a closed-by-timeout window can simply be retried. */
export function desktopFailureKey(reason: string): 'v2.login.desktopTimedOut' | 'v2.login.handoffFailed' {
  return reason === 'timeout' ? 'v2.login.desktopTimedOut' : 'v2.login.handoffFailed'
}

export interface DesktopSigninRunner {
  /** Runs one sign-in; `onOutcome` gets the leg unless it was cancelled (and can ask `isCurrent` before a side effect). */
  readonly run: (
    deps: DesktopSigninDeps,
    hubUrl: string,
    onOutcome: (leg: DesktopSigninOutcome, isCurrent: () => boolean) => Promise<void>,
    /** The run itself threw (`prepareHub` / `openAuthSession` rejected); never called for an abandoned run. */
    onError: (err: unknown) => void,
  ) => Promise<void>
  /** Abandons the pending run, if any, and reports idle at once. */
  readonly cancel: () => void
}

/**
 * The screen's handling of one pending desktop sign-in at a time. `setPending` follows the run; an
 * abandoned run never reports idle over a newer one, and its late answer reaches nobody.
 */
export function createDesktopSigninRunner(setPending: (pending: boolean) => void): DesktopSigninRunner {
  let current: DesktopSigninHandle | null = null
  return {
    run: async (deps, hubUrl, onOutcome, onError) => {
      const handle = startDesktopSignin(deps, hubUrl)
      current = handle
      setPending(true)
      try {
        let leg: CancellableSigninOutcome
        try {
          leg = await handle.result
        } catch (err) {
          if (current === handle) onError(err)
          return
        }
        if (leg.status === 'abandoned' || current !== handle) return
        await onOutcome(leg, () => current === handle)
      } finally {
        if (current === handle) {
          current = null
          setPending(false)
        }
      }
    },
    cancel: () => {
      const handle = current
      if (handle === null) return
      current = null
      handle.cancel()
      setPending(false)
    },
  }
}
