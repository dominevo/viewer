/**
 * When a build that could not be fetched may be tried again in the background (planning#909). Kept for the whole run, not
 * for a round: rounds start at every return to the foreground, and a download that fails would repeat at each of them.
 */
export const BACKOFF_FIRST_MS = 5 * 60_000
export const BACKOFF_MAX_MS = 6 * 60 * 60_000

export type Failure =
  /** Did not arrive, does not compile, was not confirmed. */
  | 'failed'
  /** The hub has other bytes than it listed. The first time only the list is old: it is asked again, and nothing failed. */
  | 'moved'
  /** Asking again cannot change the answer. */
  | 'final'

interface Tries {
  readonly count: number
  readonly notBefore: number
}

export interface DownloadBackoff {
  /** Whether it is too early to try again. */
  waits(key: string): boolean
  /** Records a failure. Answers whether it is one to tell. */
  failed(key: string, failure: Failure): boolean
  succeeded(key: string): void
}

export function createDownloadBackoff(now: () => number = Date.now): DownloadBackoff {
  const tries = new Map<string, Tries>()
  const moves = new Set<string>()
  return {
    waits: (key) => now() < (tries.get(key)?.notBefore ?? 0),
    failed: (key, failure) => {
      if (failure === 'moved' && !moves.has(key)) {
        moves.add(key)
        return false
      }
      const count = (tries.get(key)?.count ?? 0) + 1
      const wait = failure === 'final' ? Number.POSITIVE_INFINITY : Math.min(BACKOFF_FIRST_MS * 3 ** (count - 1), BACKOFF_MAX_MS)
      tries.set(key, { count, notBefore: now() + wait })
      return true
    },
    succeeded: (key) => {
      tries.delete(key)
      moves.delete(key)
    },
  }
}
