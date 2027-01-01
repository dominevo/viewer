/**
 * The host's auto-retry loop — shared by both live hosts (WebView and iframe).
 *
 * The operator's requirement was "auto riprovare in ogni caso": a manual retry
 * may make the next attempt happen SOONER, but it is never the only way one
 * happens. So the loop is armed by the state itself — every entry into `error`
 * schedules the next surface rebuild — and the manual control just resets the
 * budget and fires now.
 *
 * The one thing that holds it is the app's own hub connection: a rebuild loads
 * the page from the hub, so with the hub away it can only fail — and it kills
 * the embed, whose inner loop retries by itself on the hub's return. While the
 * hub is away nothing is rebuilt and no attempt is spent; on the return both
 * timers start afresh from the player's current state.
 *
 * A page that tries again by itself (`PlayerStatus.retry`) is left to it: the loop stands down, a manual retry goes to
 * the page, and only a page that has said nothing for {@link PAGE_SILENT_MS} is rebuilt. Where another attempt would end
 * the same, nobody makes one until a person asks.
 *
 * After a return to the front the page is also asked for one word (`awaitAnswer`): a page whose process is stopped or
 * gone says none, whatever it said last, and {@link PAGE_SILENT_MS} neither runs while it was `playing` nor is short
 * enough (planning#1777). Silent for {@link PAGE_ANSWER_MS}, it gets a new surface, once for each time it was asked.
 *
 * A surface that `dialsItself` (the app's own live picture, planning#1794) makes its own attempts and says when they
 * ended. While it makes one, nothing here runs and no budget comes back; an end that can pass (`retry: 'page'`) is this
 * loop's, and its attempt is the surface's own `rebuild`.
 *
 * Everything it does is logged, at `warn` or above, stamped with the camera.
 * `logger.ts` ships only `warn`/`error` outside DEBUG MODE, so an `info` retry
 * line would never reach the hub; and a line without `deviceId` cannot be
 * grouped per camera, which is the only question ever asked of it ("why is 102
 * worse than 101?"). One choke point (`logRetry`) so a future line cannot
 * forget either.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import type { ConnectionContextValue } from '../connection/ConnectionProvider.js'
import { log, type LogLevel } from '../lib/logger.js'
import { FAST_FIRST_DELAY_MS, nextHostRetry } from './host-retry-schedule.js'
import type { PlayerStatus } from './live-view-types.js'

/**
 * How long `connecting` may last before the surface is rebuilt.
 *
 * Must OUTLAST the inner loop's own attempts (1.5 s → 15 s), or a reload throws
 * away a session that was about to succeed — the same reasoning that sets the
 * first outer wait. 25 s clears the inner cap with room and is still short
 * enough that a resumed app recovers while the operator is looking at it.
 */
const STUCK_CONNECTING_MS = 25_000

/** The page says something at each of its attempts, and those are 40 seconds apart at the most. */
export const PAGE_SILENT_MS = 120_000

/** An alive page answers in under 100 ms. */
export const PAGE_ANSWER_MS = 5_000

/** Asks the page for a word that carries the number of the question, whatever its player is doing. */
export function pageAliveScript(question: number): string {
  return `window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:'pagealive',n:${question}})); true;`
}

/** The number a `pagealive` word answers, or null for any other message. */
export function parsePageAlive(raw: string): number | null {
  const match = /^\{"type":"pagealive","n":(\d+)\}$/.exec(raw)
  return match === null ? null : Number(match[1])
}

/** The part of the app's hub connection the loop is held on. */
export type HostRetryConnection = Pick<ConnectionContextValue, 'state' | 'startingUp'>

/**
 * Is the hub known to be away? Any state but `connected` counts, so a drop
 * holds the loop at once, without the grace the offline banner waits for. A
 * cold start also reads `connecting`, but there the page and the app dial side
 * by side and nothing says the hub is away: `startingUp` keeps the loop live.
 */
function isHubAway(connection: HostRetryConnection): boolean {
  return connection.state !== 'connected' && !connection.startingUp
}

export interface HostAutoRetryInput {
  /** The camera every line of this loop is grouped by. */
  readonly deviceId: number
  /** What the player said last, a new object each time. Its state is the loop's trigger, its reason is for the log. */
  readonly status: PlayerStatus
  /** The app's connection to the hub the surface loads from (`useConnection`). */
  readonly connection: HostRetryConnection
  /** Rebuild the player surface (WebView / iframe reload). Only a person's rebuild may wake the camera. */
  readonly rebuild: (byPerson: boolean) => void
  /** Have the page try again now, with its surface and its last picture as they are. */
  readonly askPage: () => void
  /** The picture is the app's own: see above. */
  readonly dialsItself?: boolean
  /** Replace a page that did not answer: a new surface, not a reload of this one. */
  readonly replaceSurface?: () => void
}

export interface HostAutoRetry {
  /** Retry NOW, resetting the budget. The affordance on the playback bar calls
   *  this; the loop keeps running with or without it. */
  readonly retryNow: () => void
  /**
   * A failure is in its FIRST, fast retry — do not draw it yet.
   *
   * The player reaches `error` the moment signalling fails, and the host used
   * to paint "the live stream could not be loaded" right there, with the first
   * automatic recovery 13-19 s away. Most of those failures are gone in two
   * seconds. So the host holds the CONNECTING presentation while this is true
   * and only shows the error if the fast attempt fails too — an operator sees
   * a spinner blink, not a red card they have to think about.
   *
   * It covers the first attempt ONLY. A second failure is a real one and is
   * shown immediately, retry button and all. With the hub away the attempt
   * does not come, so the hiding ends when it would have fired.
   */
  readonly settling: boolean
  /** Start waiting for the page's word; returns the number the question carries. */
  readonly awaitAnswer: () => number
  /** The page said the word of this number. */
  readonly answered: (question: number) => void
  /** The surface is replaced: nothing is waited for. */
  readonly stopAwaiting: () => void
}

/** One choke point: every line carries the camera, at a level that ships. */
function logRetry(
  level: Extract<LogLevel, 'warn' | 'error'>,
  deviceId: number,
  msg: string,
  data: Record<string, unknown>,
): void {
  log[level]('live:retry', msg, { deviceId, ...data })
}

export function useHostAutoRetry({
  deviceId,
  status,
  connection,
  rebuild,
  askPage,
  dialsItself = false,
  replaceSurface,
}: HostAutoRetryInput): HostAutoRetry {
  const { state, reason, retry } = status
  const hubAway = isHubAway(connection)
  const attemptsRef = useRef(0)
  /** Whose attempts those are. */
  const cameraRef = useRef(deviceId)
  /** The loop was held and has not started afresh yet. */
  const heldRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Render-affecting, so state rather than a ref.
  const [settling, setSettling] = useState(false)
  // The mutable pieces ride refs so the scheduling effect keys on `state` and
  // `hubAway` alone: a changing `reason` (or a new `rebuild` identity from a re-render)
  // must not restart an in-flight backoff — that would pin the delay at the
  // first step forever.
  const rebuildRef = useRef(rebuild)
  const askPageRef = useRef(askPage)
  const replaceRef = useRef(replaceSurface)
  const reasonRef = useRef(reason)
  useEffect(() => {
    rebuildRef.current = rebuild
    askPageRef.current = askPage
    replaceRef.current = replaceSurface
    reasonRef.current = reason
  }, [rebuild, askPage, replaceSurface, reason])

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  // The scheduler owns `settling` as well as the timer, and both move exactly
  // ONCE per player-state or hub transition — not per render, which is what the
  // cascading-render rule is about. Splitting the flag into its own derived
  // value would mean reading `attemptsRef` during render, which the refs rule
  // forbids for better reasons. Disabled deliberately, at the one call site.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (cameraRef.current !== deviceId) {
      cameraRef.current = deviceId
      attemptsRef.current = 0
    }
    // A stream that came back restores the full budget — a camera that drops
    // once an hour must never inherit the count from the last outage.
    if (state === 'playing' || (dialsItself ? retry === 'never' : retry !== undefined)) {
      attemptsRef.current = 0
      heldRef.current = false
      setSettling(false)
      clearTimer()
      return undefined
    }
    if (hubAway) {
      // Logged once per hold: the inner loop moves the state while we wait.
      if (!heldRef.current) {
        logRetry('warn', deviceId, 'auto-retry held — the hub is away', { state, reason: reasonRef.current })
      }
      heldRef.current = true
      const hidden = state === 'error' && attemptsRef.current === 0
      setSettling(hidden)
      if (!hidden) return undefined
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        setSettling(false)
      }, FAST_FIRST_DELAY_MS)
      return clearTimer
    }
    if (heldRef.current) {
      // Attempts spent on the outage say nothing about the hub that is back.
      heldRef.current = false
      attemptsRef.current = 0
    }
    // `connecting` covers both the cold start and the in-flight rebuild, so it
    // is normally the loop's cue to stand down and let the inner one work.
    //
    // But a STALE `connecting` is exactly the failure this outer loop was
    // written for — "an embed whose script is wedged and therefore cannot retry
    // itself" — and until now it could not see it. The foreground reconnect is
    // a fire-and-forget injection with no ack; if it produces a signalling call
    // that never settles (the embed's own socket is equally suspended, and the
    // call has no timeout), the player sits in `connecting` forever and the
    // inner loop never fires, because it only runs from an ICE failure. That is
    // the operator's "the WebRTC session does not resume".
    //
    // So `connecting` gets a watchdog rather than a clearTimer: long enough to
    // outlast the inner loop's own attempts, short enough to be a recovery.
    if (state === 'connecting' && dialsItself) {
      // Its own dials have their own limits, and end in a word.
      setSettling(false)
      clearTimer()
      return undefined
    }
    if (state === 'connecting') {
      // The rebuild landed and the player is trying again — whatever we were
      // holding back is now a spinner on its own merits.
      setSettling(false)
      if (timerRef.current !== null) return undefined
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        logRetry('warn', deviceId, 'stuck connecting — rebuilding the surface', {
          afterMs: STUCK_CONNECTING_MS,
        })
        rebuildRef.current(false)
      }, STUCK_CONNECTING_MS)
      return clearTimer
    }
    if (state !== 'error') {
      setSettling(false)
      clearTimer()
      return undefined
    }
    const action = nextHostRetry(attemptsRef.current)
    if (action.kind === 'exhausted') {
      // Never a silent stop: the surface stays on its error state (the host
      // bar renders it, reason and all) and the giving-up is on the record.
      // The manual control still resets the budget from here.
      logRetry('error', deviceId, 'auto-retry exhausted — the player stays in error', {
        attempts: action.attempts,
        reason: reasonRef.current,
      })
      setSettling(false)
      return undefined
    }
    // Only the FIRST attempt is hidden. Attempt 1 onward means the fast retry
    // already failed, so the operator is looking at a real failure and must be
    // told — with the reason and the retry control.
    setSettling(action.attempt === 0)
    logRetry('warn', deviceId, 'auto-retry scheduled', {
      attempt: action.attempt,
      delayMs: action.delayMs,
      reason: reasonRef.current,
    })
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      attemptsRef.current += 1
      logRetry('warn', deviceId, 'auto-retry rebuilding the player surface', {
        attempt: action.attempt,
      })
      rebuildRef.current(false)
    }, action.delayMs)
    return clearTimer
  }, [state, retry, hubAway, deviceId, dialsItself, clearTimer])
  /* eslint-enable react-hooks/set-state-in-effect */

  // Keyed on the status itself: each word of the page starts the wait again.
  useEffect(() => {
    if (dialsItself || status.retry !== 'page' || hubAway) return undefined
    const timer = setInterval(() => {
      // A page nobody looks at has nothing to say.
      if (AppState.currentState !== 'active') return
      logRetry('warn', deviceId, 'the page went silent — rebuilding the surface', { afterMs: PAGE_SILENT_MS })
      rebuildRef.current(false)
    }, PAGE_SILENT_MS)
    return () => clearInterval(timer)
  }, [status, hubAway, deviceId, dialsItself])

  const questionRef = useRef(0)
  const answerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const stopAwaiting = useCallback((): void => {
    if (answerTimerRef.current === null) return
    clearTimeout(answerTimerRef.current)
    answerTimerRef.current = null
  }, [])
  const awaitAnswer = useCallback((): number => {
    stopAwaiting()
    questionRef.current += 1
    answerTimerRef.current = setTimeout(() => {
      answerTimerRef.current = null
      if (AppState.currentState !== 'active') return
      logRetry('warn', deviceId, 'no word from the page after a return — new surface', { afterMs: PAGE_ANSWER_MS })
      replaceRef.current?.()
    }, PAGE_ANSWER_MS)
    return questionRef.current
  }, [deviceId, stopAwaiting])
  const answered = useCallback(
    (question: number): void => {
      if (question === questionRef.current) stopAwaiting()
    },
    [stopAwaiting],
  )
  // A wait does not outlive the app's visit: on the next one it would fire before the page could speak.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') stopAwaiting()
    })
    return () => {
      sub.remove()
      stopAwaiting()
    }
  }, [stopAwaiting])

  const retryNow = useCallback((): void => {
    clearTimer()
    attemptsRef.current = 0
    setSettling(false)
    if (retry !== undefined && !dialsItself) {
      logRetry('warn', deviceId, 'manual retry — the page tries again now', { reason: reasonRef.current })
      askPageRef.current()
      return
    }
    logRetry('warn', deviceId, 'manual retry — budget reset, rebuilding now', {
      reason: reasonRef.current,
    })
    rebuildRef.current(true)
  }, [clearTimer, deviceId, retry, dialsItself])

  return { retryNow, settling, awaitAnswer, answered, stopAwaiting }
}
