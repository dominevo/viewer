/**
 * The browser half of the foreign-origin sign-in (`web-handoff.ts`).
 *
 * Click → `openSigninWindow()` (a blank popup NOW, inside the gesture; one
 * opened after an await is what blockers block) → `beginWebSignin()` computes
 * the PKCE pair and points the popup at the hub, or, when the popup was
 * blocked, leaves this tab for the hub. The callback page (`/auth/callback`)
 * then either forwards the raw query and closes (it runs in our popup), or
 * finishes the sign-in itself (a tab).
 *
 * The forward travels by `postMessage` to the opener when there is one, and ALWAYS
 * also over a same-origin BroadcastChannel: a hub that sends
 * Cross-Origin-Opener-Policy severs `window.opener` (and makes `popup.closed`
 * read true from the first moment), so neither can be relied on.
 */
import {
  createWebHandoff,
  discardPending,
  savePending,
  takePending,
  type PendingStorage,
  type PendingWebHandoff,
} from './web-handoff.js'
import { type AppLocale } from '../../shared/app-locales.js'

export const SIGNIN_POPUP_NAME = 'dominevo-web-signin'
export const SIGNIN_MESSAGE = 'dominevo:web-signin-result'
export const SIGNIN_CHANNEL = 'dominevo-web-signin'
const POPUP_FEATURES = 'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes'
/** How long the opener waits for an answer: the pending entry's own lifetime. */
export const SIGNIN_WAIT_MS = 5 * 60_000

/** A blank popup, or null when blocked. */
export function openSigninWindow(): Window | null {
  try {
    return window.open('about:blank', SIGNIN_POPUP_NAME, POPUP_FEATURES) ?? null
  } catch {
    return null
  }
}

function pendingStorage(): PendingStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Take (read and delete) the pending entry of `state`; null when absent or expired. */
export function takePendingFor(state: string): PendingWebHandoff | null {
  const storage = pendingStorage()
  return storage === null ? null : takePending(storage, state)
}

export function discardPendingFor(state: string): void {
  const storage = pendingStorage()
  if (storage !== null) discardPending(storage, state)
}

export type WebSigninStart = { readonly mode: 'popup' | 'redirect'; readonly state: string }

/** Start the sign-in on `hubUrl`; null when nothing could be stored (storage blocked). */
export async function beginWebSignin(input: {
  readonly hubUrl: string
  readonly popup: Window | null
  readonly lang?: AppLocale
}): Promise<WebSigninStart | null> {
  const storage = pendingStorage()
  if (storage === null) {
    input.popup?.close()
    return null
  }
  const mode = input.popup === null ? 'redirect' : 'popup'
  const { url, pkce } = await createWebHandoff({
    hubUrl: input.hubUrl,
    pageOrigin: window.location.origin,
    ...(input.lang !== undefined ? { lang: input.lang } : {}),
  })
  savePending(storage, { state: pkce.state, codeVerifier: pkce.codeVerifier, hubUrl: input.hubUrl })
  if (input.popup === null) window.location.assign(url)
  else input.popup.location.href = url
  return { mode, state: pkce.state }
}

/** The raw query a message carries, when it is the callback page's forward. */
export function signinSearchOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null
  const message = data as { type?: unknown; search?: unknown }
  return message.type === SIGNIN_MESSAGE && typeof message.search === 'string' ? message.search : null
}

/** An answer belongs to this run when it carries our state, or none (a refusal sent before the hub could read ours). */
function answersState(search: string, state: string): boolean {
  const echoed = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('state')
  return echoed === null || echoed === state
}

export interface SigninWait {
  /** The raw callback query, or null when cancelled or when nobody answered in time. */
  readonly done: Promise<string | null>
  readonly cancel: () => void
}

/**
 * Wait for the callback's answer: a message from THIS origin sent by THAT
 * window, or the same-origin channel. `popup.closed` is deliberately not read:
 * under a hub COOP it is true from the start, which would end every sign-in
 * before it began. A popup the person closes ends by timeout, or by clicking
 * the button again.
 */
export function awaitSigninResult(
  popup: Window,
  state: string,
  waitMs: number = SIGNIN_WAIT_MS,
): SigninWait {
  let finish: (value: string | null) => void = () => undefined
  const done = new Promise<string | null>((resolve) => {
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SIGNIN_CHANNEL)
    const finishWith = (value: string | null): void => {
      window.removeEventListener('message', onMessage)
      channel?.close()
      clearTimeout(timer)
      resolve(value)
    }
    const accept = (search: string | null): void => {
      if (search !== null && answersState(search, state)) finishWith(search)
    }
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== window.location.origin || event.source !== popup) return
      accept(signinSearchOf(event.data))
    }
    const timer = setTimeout(() => finishWith(null), waitMs)
    window.addEventListener('message', onMessage)
    if (channel !== null) channel.onmessage = (event: MessageEvent) => accept(signinSearchOf(event.data))
    finish = finishWith
  })
  return { done, cancel: () => finish(null) }
}

/** In the callback page: true when it runs inside the popup this app opened (the opener may be severed). */
export function runsInSigninPopup(): boolean {
  return window.name === SIGNIN_POPUP_NAME
}

/** The query the callback arrived with, removed from the address bar at once: a code must not sit in history, a bookmark or a screenshot. */
export function stripCallbackQuery(): string {
  const search = window.location.search
  try {
    window.history.replaceState(window.history.state, '', window.location.pathname)
  } catch {
    // an address bar that cannot be rewritten still gets the code consumed
  }
  return search
}

/** Popup case: hand the query to the opener (same origin only) and over the channel, then close. */
export function forwardToOpener(search: string): void {
  const message = { type: SIGNIN_MESSAGE, search }
  window.opener?.postMessage(message, window.location.origin)
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(SIGNIN_CHANNEL)
    channel.postMessage(message)
    channel.close()
  }
  window.close()
}
