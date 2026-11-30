/**
 * The browser half of the foreign-origin sign-in (`web-handoff.ts`).
 *
 * Click → `openSigninWindow()` (a blank popup NOW, inside the gesture; one
 * opened after an await is what blockers block) → `beginWebSignin()` computes
 * the PKCE pair and points the popup at the hub, or, when the popup was
 * blocked, leaves this tab for the hub (`mode: 'redirect'`). The callback page
 * (`/auth/callback`) then either forwards the raw query to its opener and
 * closes (popup), or finishes the sign-in itself (redirect).
 */
import {
  clearPending,
  createWebHandoff,
  savePending,
  type PendingStorage,
  type WebHandoffMode,
} from './web-handoff.js'

export const SIGNIN_POPUP_NAME = 'dominevo-web-signin'
export const SIGNIN_MESSAGE = 'dominevo:web-signin-result'
const POPUP_FEATURES = 'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes'
const POPUP_CLOSED_POLL_MS = 500

/** A blank popup, or null when blocked. */
export function openSigninWindow(): Window | null {
  try {
    return window.open('about:blank', SIGNIN_POPUP_NAME, POPUP_FEATURES) ?? null
  } catch {
    return null
  }
}

function sessionPending(): PendingStorage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** Start the sign-in on `hubUrl`; returns the mode used, or null when nothing could be stored (storage blocked). */
export async function beginWebSignin(input: {
  readonly hubUrl: string
  readonly popup: Window | null
  readonly lang?: 'en' | 'it'
}): Promise<WebHandoffMode | null> {
  const storage = sessionPending()
  if (storage === null) {
    input.popup?.close()
    return null
  }
  const mode: WebHandoffMode = input.popup === null ? 'redirect' : 'popup'
  const { url, pkce } = await createWebHandoff({
    hubUrl: input.hubUrl,
    pageOrigin: window.location.origin,
    ...(input.lang !== undefined ? { lang: input.lang } : {}),
  })
  savePending(storage, { state: pkce.state, codeVerifier: pkce.codeVerifier, hubUrl: input.hubUrl, mode })
  if (input.popup === null) window.location.assign(url)
  else input.popup.location.href = url
  return mode
}

/** The raw query a message carries, when it is the callback page's forward. */
export function signinSearchOf(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null
  const message = data as { type?: unknown; search?: unknown }
  return message.type === SIGNIN_MESSAGE && typeof message.search === 'string' ? message.search : null
}

/**
 * Wait for the popup's answer: a message from THIS origin, sent by THAT window.
 * Resolves the raw query, or null when the popup was closed without answering.
 */
export function awaitSigninResult(popup: Window): Promise<string | null> {
  return new Promise((resolve) => {
    const finish = (value: string | null): void => {
      window.removeEventListener('message', onMessage)
      clearInterval(timer)
      resolve(value)
    }
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== window.location.origin || event.source !== popup) return
      const search = signinSearchOf(event.data)
      if (search !== null) finish(search)
    }
    const timer = setInterval(() => {
      if (popup.closed) finish(null)
    }, POPUP_CLOSED_POLL_MS)
    window.addEventListener('message', onMessage)
  })
}

/** In the callback page: true when it runs inside the popup this app opened. */
export function runsInSigninPopup(): boolean {
  return window.opener !== null && window.opener !== undefined && window.name === SIGNIN_POPUP_NAME
}

/** In the callback page, popup case: hand the query to the opener (same origin only) and close. */
export function forwardToOpener(search: string): void {
  window.opener?.postMessage({ type: SIGNIN_MESSAGE, search }, window.location.origin)
  window.close()
}

export function discardPending(): void {
  const storage = sessionPending()
  if (storage !== null) clearPending(storage)
}

export function loadPendingStorage(): PendingStorage | null {
  return sessionPending()
}
