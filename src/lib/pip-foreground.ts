/**
 * What a return to the foreground does while the video may still be in system
 * PiP. Pure, so the gate is testable without a WebView.
 *
 * The failure it prevents: the operator returns by tapping the app icon with
 * PiP still up, and the host used to rebuild the peer on the SAME `<video>`
 * that WebKit was still presenting in the PiP window. The restore to inline
 * landed on a swapped element mid-transition and the app took no touch.
 * Rule: never touch the stream while the page is presenting PiP — ask the page
 * to leave PiP, and rebuild only afterwards, and only if the stream needs it.
 */

/** PiP exit settles on the page's `inline` report; give the compositor a beat. */
export const PIP_RESTORE_SETTLE_MS = 500
/** The `inline` report never came (page gone, element replaced): stop waiting. */
export const PIP_RESTORE_FALLBACK_MS = 5000

/**
 * Wait this long after `active` before asking the page to leave PiP (#1214).
 * On the return from PiP, WebKit runs its own PiP → inline restore; the old
 * code injected `webkitSetPresentationMode('inline')` in the very tick of
 * `active`, overlapping it. The hypothesis is that the overlap leaves a window
 * above the app that swallows every touch. The page usually reports `inline`
 * by itself inside this window, and then no request is made at all.
 */
export const PIP_EXIT_SETTLE_MS = 600
/**
 * What an app-icon / app-switcher return does while PiP is still up (#1214).
 * Exactly one is live; flip the constant to switch.
 *  - `deferred-exit`: after `PIP_EXIT_SETTLE_MS`, ask the page to go inline
 *    unless it already did (the live behaviour).
 *  - `leave-in-pip`: never force inline. The video stays in the PiP window
 *    until the user closes it or restores it from the PiP window; the peer is
 *    not rebuilt meanwhile and the usual settle + reconnect runs when the page
 *    reports a non-PiP mode, with no fallback timer (nothing is wrong while PiP
 *    is up). Its cost: the in-app player stays a placeholder until then, and a
 *    tap on it does not yet bring the video back (needs a host affordance).
 * Why the alternative exists: the operator sees the whole app dead only on an
 * icon return, never via the PiP restore button, which fits our programmatic
 * exit overlapping iOS bringing the app forward.
 */
export type PipReturnStrategy = 'deferred-exit' | 'leave-in-pip'
export const PIP_RETURN_STRATEGY: PipReturnStrategy = 'deferred-exit'

export interface PipReturnPlan {
  /** Schedule the (conditional) exit request. */
  readonly requestExit: boolean
  /** Arm the "inline never came" fallback. */
  readonly armFallback: boolean
}

export function pipReturnPlan(strategy: PipReturnStrategy): PipReturnPlan {
  return strategy === 'leave-in-pip'
    ? { requestExit: false, armFallback: false }
    : { requestExit: true, armFallback: true }
}

/** Gesture probes (#1214) log only this long after a PiP return. */
export const PIP_RETURN_PROBE_WINDOW_MS = 30_000
/** The root touch probe logs at most once per this interval. */
export const ROOT_TOUCH_LOG_INTERVAL_MS = 1000

export const PIP_MODE_ACTIVE = 'picture-in-picture'

/**
 * After the settle: ask the page to leave PiP only if it still presents it.
 * Anything else (inline already reported, never reported) needs no request.
 */
export function decideExitRequest(lastPipMode: string | null): 'request' | 'skip' {
  return lastPipMode === PIP_MODE_ACTIVE ? 'request' : 'skip'
}

export interface RootTouchLogInput {
  /** No touch was logged since the last `active`. */
  readonly firstSinceActive: boolean
  readonly nowMs: number
  readonly lastLoggedMs: number | null
}

/** The first touch after each foreground, then at most one per second. */
export function shouldLogRootTouch(input: RootTouchLogInput): boolean {
  if (input.firstSinceActive) return true
  return input.lastLoggedMs === null || input.nowMs - input.lastLoggedMs >= ROOT_TOUCH_LOG_INTERVAL_MS
}

/** Is `nowMs` inside the probe window that follows a PiP return? */
export function withinPipReturnWindow(nowMs: number, returnedAtMs: number | null): boolean {
  return returnedAtMs !== null && nowMs - returnedAtMs <= PIP_RETURN_PROBE_WINDOW_MS
}

export type ForegroundAction =
  /** Not a return from background — nothing to do. */
  | 'none'
  /** Peer may be dead: rebuild it now. */
  | 'reconnect'
  /** Page is presenting PiP: ask it to leave, rebuild only after `inline`. */
  | 'exit-pip-then-reconnect'

export interface ForegroundInput {
  readonly backgrounded: boolean
  readonly lastPipMode: string | null
}

export function decideForeground(input: ForegroundInput): ForegroundAction {
  if (!input.backgrounded) return 'none'
  return input.lastPipMode === PIP_MODE_ACTIVE ? 'exit-pip-then-reconnect' : 'reconnect'
}

/**
 * After the PiP window closed: does the peer need rebuilding? Assumption, not
 * yet proven on a device: PiP keeps the page's media alive in the background,
 * so a stream that is still `playing` was never suspended and a rebuild would
 * only re-stall it. Anything else is rebuilt.
 */
export function needsReconnectAfterPipExit(playerState: string): boolean {
  return playerState !== 'playing'
}

/**
 * A floating window that had ended this long before the app was in front again
 * ended while the app was away (planning#1777). Less than this is the system's
 * own restore on the way back, which is left alone.
 */
export const PIP_ENDED_AWAY_MS = 2000

/** Did the floating window end while the app was away? `endedAt` null: it did not end. */
export function endedWhileAway(endedAt: number | null, returnedAt: number): boolean {
  return endedAt !== null && returnedAt - endedAt >= PIP_ENDED_AWAY_MS
}

/**
 * Ask WebKit to bring the video back inline. Guarded, ES5, ends truthy. Posts
 * `{type:'pipexit', modeAtCall, called, ts}` back so the host can log whether
 * the request was still needed (`modeAtCall`) and whether it was made.
 */
export const PIP_EXIT_SCRIPT: string =
  `(function(){var v=document.querySelector('video');var called=false;` +
  `var mode=v&&v.webkitPresentationMode?String(v.webkitPresentationMode):null;` +
  `if(v&&typeof v.webkitSetPresentationMode==='function'&&v.webkitPresentationMode==='picture-in-picture'){` +
  `try{v.webkitSetPresentationMode('inline');called=true;}catch(e){}}` +
  `else if(document.pictureInPictureElement&&document.exitPictureInPicture){` +
  `try{document.exitPictureInPicture();called=true;}catch(e){}}` +
  `try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(` +
  `JSON.stringify({type:'pipexit',modeAtCall:mode,called:called,ts:Date.now()}));}catch(e){}})(); true;`
