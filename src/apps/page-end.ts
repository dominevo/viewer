/**
 * page-end — how often a web page the system ended is opened again by itself (planning#1775).
 *
 * The system ends the page of a web view to get its memory back, which an absence does now and then: opening it again
 * is right. A page that brings the system to end it again as soon as it is up would be opened for ever. So within
 * {@link PAGE_END_WINDOW_MS} it is opened again {@link PAGE_REOPENS_MAX} times, and the next end gives up. A page that
 * takes a few seconds to load and dies goes through all of that well inside the window; ends further apart than a
 * minute never reach the third.
 */
export const PAGE_END_WINDOW_MS = 120_000
export const PAGE_REOPENS_MAX = 2

export interface PageEndBound {
  /** The page ended: whether it may be opened again by itself. */
  readonly mayReopen: () => boolean
  /** A person asked for the page: what ended before no longer counts. */
  readonly reset: () => void
}

export function createPageEndBound(now: () => number = () => Date.now()): PageEndBound {
  let ends: readonly number[] = []
  return {
    mayReopen: () => {
      const at = now()
      ends = [...ends.filter((end) => at - end < PAGE_END_WINDOW_MS), at]
      return ends.length <= PAGE_REOPENS_MAX
    },
    reset: () => {
      ends = []
    },
  }
}
