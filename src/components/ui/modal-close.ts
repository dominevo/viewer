/**
 * How a modal leaves (planning#1777, #1337). An iOS Modal unmounted while visible can leave a clear controller on top
 * that takes every touch, a possible cause of a page that stops answering. So a modal stays mounted and says
 * `visible={false}`, keeps what it showed until it is gone, and whatever opens something else waits for that.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'

import { MODAL_DISMISS_SETTLE_MS } from '../../activity/present-after-dismiss.js'
import { log } from '../../lib/logger.js'

/**
 * Calls `onClosed` when `shown` (the frame is on the screen) turns false. iOS reports the end of the dismissal itself
 * (`onDismiss`, the returned function); if it never does, the time a dismissal takes stands in for it, and `onClosed` is
 * told so (`timedOut`); `standInMs` is how long to wait for it. Elsewhere nothing is dismissed after the frame has left
 * the tree.
 */
export function useClosedSignal(
  shown: boolean,
  onClosed: ((timedOut: boolean) => void) | undefined,
  standInMs: number = MODAL_DISMISS_SETTLE_MS,
): () => void {
  const latest = useRef(onClosed)
  useLayoutEffect(() => {
    latest.current = onClosed
  })
  const wasShown = useRef(false)
  const pending = useRef(false)
  const finish = useCallback((timedOut: boolean): void => {
    if (!pending.current) return
    pending.current = false
    latest.current?.(timedOut)
  }, [])
  const settle = useCallback((): void => finish(false), [finish])
  useLayoutEffect(() => {
    const closing = !shown && wasShown.current
    wasShown.current = shown
    pending.current = closing
    if (!closing) return undefined
    if (Platform.OS !== 'ios') {
      settle()
      return undefined
    }
    const timer = setTimeout(() => finish(true), standInMs)
    return () => clearTimeout(timer)
  }, [shown, settle, finish, standInMs])
  return settle
}

/** The same value, or two plain objects whose fields are. */
function sameHeld(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false
  const left = Object.entries(a)
  const right = new Map(Object.entries(b))
  return left.length === right.size && left.every(([key, value]) => Object.is(value, right.get(key)))
}

/**
 * What was last given while `open`: what a closing modal goes on showing. `null` until it was open once. The fields of
 * `value` must keep their identity while the component renders again on its own (props, memos), or it never settles.
 */
export function useHeldWhileOpen<T>(value: T, open: boolean): T | null {
  const [held, setHeld] = useState<T | null>(null)
  if (open && !sameHeld(held, value)) setHeld(() => value)
  return open ? value : held
}

export interface AfterClose {
  /** Close the menu; `action` starts once it is gone (`run`). On the web nothing refuses, and the press itself is needed: at once. */
  readonly closeThen: (close: () => void, action: () => void) => void
  /** The menu is gone: start what was waiting. */
  readonly run: () => void
  /** The menu was opened again: what was waiting is no longer asked for. */
  readonly drop: () => void
}

/** An action picked in a menu that opens something else, or changes the page under it. Not for play, seek, pause or a value. */
export function useAfterClose(): AfterClose {
  const waiting = useRef<(() => void) | null>(null)
  const run = useCallback((): void => {
    const action = waiting.current
    waiting.current = null
    action?.()
  }, [])
  // Taken off the screen before the menu was gone (its page changed): the pick still counts.
  useEffect(() => run, [run])
  return useMemo(
    () => ({
      closeThen: (close: () => void, action: () => void): void => {
        if (Platform.OS === 'web') {
          close()
          action()
          return
        }
        waiting.current = action
        close()
      },
      run,
      drop: (): void => {
        if (waiting.current !== null) log.info('live:pip', 'menu pick dropped: the menu was opened again')
        waiting.current = null
      },
    }),
    [run],
  )
}
