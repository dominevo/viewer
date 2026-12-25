/**
 * foreground-timeout — a time limit on something the person waits for, counted only while the app can run.
 *
 * A suspended app stops its timers and its work together, but on the way back an overdue timer can fire before the work
 * says its next word, and blames it for a silence that was the app's own. So the limit is lifted when the app goes to
 * the background and starts whole when it is active again. `inactive` (a call, the notification shade) suspends nothing.
 */
import { AppState } from 'react-native'

/** Calls `onEnd` once after `ms`. The answer ends the wait without calling it. */
export function foregroundTimeout(onEnd: () => void, ms: number): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const lift = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }
  const arm = (): void => {
    timer = setTimeout(() => {
      stop()
      onEnd()
    }, ms)
  }
  const subscription = AppState.addEventListener('change', (status) => {
    if (status === 'background') lift()
    else if (status === 'active' && timer === null) arm()
  })
  const stop = (): void => {
    lift()
    subscription.remove()
  }
  if (AppState.currentState !== 'background') arm()
  return stop
}
