/**
 * kit-ai-timers — the bounds of the shell's AI (planning#1520), and the timer they are measured with.
 *
 * Nothing the shell does not own may keep a person waiting for ever: an engine that never answers, a storage read
 * that never comes back. The timer is injected so the specs drive time by hand; the hook passes the platform's.
 *
 * THE EXCEPTION: the bounds are only as good as the timer source. One that throws when a timer is set arms
 * nothing (`safeAiTimers`), so that wait is not bounded and ends only when the work itself settles.
 */

/**
 * A run that has not settled after this long is ended as `error`, and its engine is told to stop. For a chat it is
 * the longest wait for the NEXT piece of the answer, the first included: a slow model that is writing is not cut.
 */
export const AI_RUN_TIMEOUT_MS = 180_000
/** The whole of a chat, however steadily it is written. */
export const AI_CHAT_CEILING_MS = 600_000
/**
 * How long a chat waits for the person's answer to a question in the middle of it. The question then counts as not
 * answered: the sheet closes and the run ends. It is what ends a run whose sheet never appeared.
 */
export const AI_CONSENT_HOLD_MS = 300_000
/** After a cancel or a timeout, an engine that takes one run at a time is given this long to settle before it is freed. */
export const AI_ENGINE_SETTLE_TIMEOUT_MS = 30_000
/** A read or a write of the stored consent that has not settled after this long counts as failed. */
export const AI_CONSENT_STORE_TIMEOUT_MS = 5_000

/** Stops a timer. Calling it after the timer fired, or twice, does nothing. */
export type AiTimerClear = () => void

export interface AiTimers {
  /** Calls `run` once, `ms` from now, unless the answer is called first. */
  set(run: () => void, ms: number): AiTimerClear
}

const noop = (): void => undefined

/** The promise of work that may throw before it has one. */
export function promised<T>(start: () => Promise<T>): Promise<T> {
  try {
    return Promise.resolve(start())
  } catch {
    return Promise.reject(new Error('threw before it started'))
  }
}

/**
 * Whether `work` settled (either way) within `ms`. `false` is "not yet": the work goes on, and whoever started it
 * still hears its answer through their own handlers. The timer is cleared when the work settles first.
 */
export function settledWithin(timers: AiTimers, ms: number, work: Promise<unknown>): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const clear = timers.set(() => resolve(false), ms)
    const settled = (): void => {
      clear()
      resolve(true)
    }
    work.then(settled, settled)
  })
}

/** A timer source that survives itself: one that throws on `set` never fires, one that throws on clear is left. */
export function safeAiTimers(timers: AiTimers): AiTimers {
  return {
    set(run, ms) {
      try {
        const clear = timers.set(() => {
          try {
            run()
          } catch {
            // A bound that fails to act must not throw into the platform's timer.
          }
        }, ms)
        return () => {
          try {
            clear()
          } catch {
            // Nothing to do: the callback checks its own state when it fires.
          }
        }
      } catch {
        return noop
      }
    },
  }
}
