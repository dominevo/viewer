/**
 * page-clock — where the player page's times fall on the app's clock (planning#1652, planning#1368).
 *
 * The page counts milliseconds since its own navigation (`pageMs`); the app reads its own clock when a message arrives.
 * `arrival - pageMs` is the page's start on the app's clock plus the time the message waited, and a wait is never
 * negative, so the SMALLEST value seen is the closest one: the page did not start later than that. When the page
 * ANSWERS something the app sent, the start is bounded on the other side too: it did not answer before it was asked.
 * The distance between the two bounds is how wrong a joined time can be.
 */

/** Two clocks that tick in whole milliseconds may disagree by this much without either having stepped. */
export const CLOCK_GRAIN_MS = 2

export interface PageClock {
  /** The page started no later than this. */
  readonly latestStartMs: number | null
  /** The page started no earlier than this. */
  readonly earliestStartMs: number | null
}

export const NO_PAGE_CLOCK: PageClock = { latestStartMs: null, earliestStartMs: null }

/** The page's start as close as the reports so far allow, with one more that arrived at `nowMs`. */
export function closerPageStart(knownMs: number | null, nowMs: number, pageMs: number): number {
  return Math.min(knownMs ?? Number.POSITIVE_INFINITY, nowMs - pageMs)
}

/** A report arrived at `nowMs`. */
export function heard(clock: PageClock, nowMs: number, pageMs: number): PageClock {
  return { ...clock, latestStartMs: closerPageStart(clock.latestStartMs, nowMs, pageMs) }
}

/** At `pageMs` the page took what the app had sent at `askedMs`. */
export function answered(clock: PageClock, askedMs: number, pageMs: number): PageClock {
  return { ...clock, earliestStartMs: Math.max(clock.earliestStartMs ?? Number.NEGATIVE_INFINITY, askedMs - pageMs) }
}

/** A page time on the app's clock; `null` before any report, or when one of the clocks was stepped in between. */
export function placed(clock: PageClock, pageMs: number): number | null {
  const { latestStartMs, earliestStartMs } = clock
  if (latestStartMs === null) return null
  if (earliestStartMs !== null && earliestStartMs - latestStartMs > CLOCK_GRAIN_MS) return null
  return latestStartMs + pageMs
}

/** How much later than it happened a placed time can be; `null` when the page answered nothing. */
export function joinSlackMs(clock: PageClock): number | null {
  const { latestStartMs, earliestStartMs } = clock
  if (latestStartMs === null || earliestStartMs === null) return null
  return Math.max(0, Math.round(latestStartMs - earliestStartMs))
}
