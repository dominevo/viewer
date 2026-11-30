/**
 * One foreign-origin sign-in run, from the click to a session (or why not).
 * The login screen starts it and renders its outcome; everything with a
 * window, a storage or the wire is here so it is specified without the screen.
 */
import {
  exchangeWebCode,
  parseWebCallback,
  type WebHandoffError,
} from './web-handoff.js'
import {
  awaitSigninResult,
  beginWebSignin,
  discardPendingFor,
  openSigninWindow,
  takePendingFor,
  type SigninWait,
} from './web-handoff-window.js'
import type { FetchLike } from './hub-auth-wire.js'
import { type AppLocale } from '../../shared/app-locales.js'

export type WebSigninOutcome =
  | { readonly kind: 'signed-in'; readonly token: string; readonly refreshToken: string | null }
  | { readonly kind: 'error'; readonly error: WebHandoffError }
  /** The person closed it, cancelled on the hub, clicked again, or nobody answered. */
  | { readonly kind: 'dismissed' }
  /** This tab left for the hub; the callback route finishes. */
  | { readonly kind: 'redirected' }

export interface WebSigninRun {
  readonly done: Promise<WebSigninOutcome>
  /** Ends the wait and clears the pending entry. */
  readonly cancel: () => void
}

/**
 * Call from the click handler, before any await: the popup must open inside the
 * gesture. Exactly one listener and one pending entry exist per run, and both
 * are gone when it ends, whatever the outcome.
 */
export function startWebSignin(input: {
  readonly hubUrl: string
  readonly lang?: AppLocale
  readonly fetchFn?: FetchLike
}): WebSigninRun {
  const popup = openSigninWindow()
  let cancelled = false
  let wait: SigninWait | null = null
  const done = (async (): Promise<WebSigninOutcome> => {
    let state: string | null = null
    try {
      const begun = await beginWebSignin({
        hubUrl: input.hubUrl,
        popup,
        ...(input.lang !== undefined ? { lang: input.lang } : {}),
      })
      if (begun === null) return { kind: 'error', error: 'failed' }
      if (begun.mode === 'redirect' || popup === null) return { kind: 'redirected' }
      state = begun.state
      if (cancelled) return { kind: 'dismissed' }
      wait = awaitSigninResult(popup, begun.state)
      const search = await wait.done
      const pending = takePendingFor(begun.state)
      state = null
      if (search === null || pending === null) return { kind: 'dismissed' }
      const callback = parseWebCallback(search, pending.state)
      if (callback.status === 'error') {
        return callback.error === 'cancelled' ? { kind: 'dismissed' } : { kind: 'error', error: callback.error }
      }
      const result = await exchangeWebCode(pending, { code: callback.code, state: pending.state }, input.fetchFn)
      return result.status === 'ok'
        ? { kind: 'signed-in', token: result.token, refreshToken: result.refreshToken }
        : { kind: 'error', error: result.error }
    } catch {
      return { kind: 'error', error: 'failed' }
    } finally {
      if (state !== null) discardPendingFor(state)
    }
  })()
  return {
    done,
    cancel: () => {
      cancelled = true
      wait?.cancel()
    },
  }
}
